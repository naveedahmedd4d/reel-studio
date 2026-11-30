import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DirStore } from "../src/storage/dir-store";
import { pullPrefix, pushPrefix } from "../src/storage/sync";

let remoteRoot: string;
let localRoot: string;
let store: DirStore;

const put = (root: string, key: string, body: string, mtimeMs?: number) => {
  const p = path.join(root, key);
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, body);
  if (mtimeMs) utimesSync(p, mtimeMs / 1000, mtimeMs / 1000);
  return p;
};
const read = (root: string, key: string) => readFileSync(path.join(root, key), "utf8");

beforeEach(() => {
  remoteRoot = mkdtempSync(path.join(tmpdir(), "rs-remote-"));
  localRoot = mkdtempSync(path.join(tmpdir(), "rs-local-"));
  store = new DirStore(remoteRoot);
});
afterEach(() => {
  rmSync(remoteRoot, { recursive: true, force: true });
  rmSync(localRoot, { recursive: true, force: true });
});

describe("DirStore", () => {
  it("lists keys under a prefix recursively, sorted, with size and modified time", async () => {
    put(remoteRoot, "projects/a/clips/b.mp4", "bb", 5_000_000);
    put(remoteRoot, "projects/a/beats.json", "{}", 6_000_000);
    put(remoteRoot, "projects/other/x.txt", "x");
    const list = await store.list("projects/a/");
    expect(list.map((o) => o.key)).toEqual(["projects/a/beats.json", "projects/a/clips/b.mp4"]);
    expect(list[1]).toMatchObject({ size: 2, modifiedMs: 5_000_000 });
  });

  it("returns an empty list for a prefix that does not exist", async () => {
    expect(await store.list("projects/nope/")).toEqual([]);
  });

  it("refuses keys that try to leave the store", async () => {
    await expect(store.download("../secret", path.join(localRoot, "x"))).rejects.toThrow(/invalid/i);
    await expect(store.upload("/etc/passwd", path.join(localRoot, "x"), 1)).rejects.toThrow(/invalid/i);
    await expect(store.list("../")).rejects.toThrow(/invalid/i);
  });

  it("keeps the modified time you give it on upload", async () => {
    const src = put(localRoot, "f.txt", "hello");
    await store.upload("projects/a/f.txt", src, 7_000_000);
    expect((await store.list("projects/a/"))[0]?.modifiedMs).toBe(7_000_000);
    expect(read(remoteRoot, "projects/a/f.txt")).toBe("hello");
  });
});

describe("pullPrefix", () => {
  it("downloads everything under the prefix and keeps the remote modified time", async () => {
    put(remoteRoot, "projects/a/clips/g1.mp4", "clip1", 9_000_000);
    put(remoteRoot, "projects/b/clips/g1.mp4", "other reel");
    const r = await pullPrefix(store, localRoot, "projects/a/");
    expect(r).toMatchObject({ files: 1, transferred: 1, bytes: 5 });
    expect(read(localRoot, "projects/a/clips/g1.mp4")).toBe("clip1");
    expect(statSync(path.join(localRoot, "projects/a/clips/g1.mp4")).mtimeMs).toBe(9_000_000);
    expect(existsSync(path.join(localRoot, "projects/b"))).toBe(false);
  });

  it("skips files that already match, so a second pull moves nothing", async () => {
    put(remoteRoot, "projects/a/x.txt", "same", 9_000_000);
    await pullPrefix(store, localRoot, "projects/a/");
    const again = await pullPrefix(store, localRoot, "projects/a/");
    expect(again).toMatchObject({ files: 1, transferred: 0, bytes: 0 });
  });

  it("replaces a local file when the remote one is newer or a different size", async () => {
    put(localRoot, "projects/a/x.txt", "old", 1_000_000);
    put(remoteRoot, "projects/a/x.txt", "newer content", 9_000_000);
    await pullPrefix(store, localRoot, "projects/a/");
    expect(read(localRoot, "projects/a/x.txt")).toBe("newer content");
  });

  it("never deletes local files that are not in the store", async () => {
    put(localRoot, "projects/a/local-only.txt", "keep me");
    put(remoteRoot, "projects/a/x.txt", "x");
    await pullPrefix(store, localRoot, "projects/a/");
    expect(read(localRoot, "projects/a/local-only.txt")).toBe("keep me");
  });

  it("leaves no half-written file when a download fails", async () => {
    put(remoteRoot, "projects/a/x.txt", "x");
    const broken = Object.assign(Object.create(store), {
      download: async (_k: string, dest: string) => { writeFileSync(dest, "par"); throw new Error("network dropped"); },
    });
    await expect(pullPrefix(broken, localRoot, "projects/a/")).rejects.toThrow("network dropped");
    expect(existsSync(path.join(localRoot, "projects/a/x.txt"))).toBe(false);
    expect(existsSync(path.join(localRoot, "projects/a/x.txt.part"))).toBe(false);
  });
});

describe("pushPrefix", () => {
  it("uploads new local files and keeps their modified time", async () => {
    put(localRoot, "projects/a/renders/final.mp4", "video", 8_000_000);
    const r = await pushPrefix(store, localRoot, "projects/a/");
    expect(r).toMatchObject({ files: 1, transferred: 1, bytes: 5 });
    expect(read(remoteRoot, "projects/a/renders/final.mp4")).toBe("video");
    expect((await store.list("projects/a/"))[0]?.modifiedMs).toBe(8_000_000);
  });

  it("is a no-op right after a pull (nothing changed, so nothing is uploaded)", async () => {
    put(remoteRoot, "projects/a/x.txt", "x", 9_000_000);
    await pullPrefix(store, localRoot, "projects/a/");
    expect(await pushPrefix(store, localRoot, "projects/a/")).toMatchObject({ transferred: 0 });
  });

  it("uploads only what the job changed", async () => {
    put(remoteRoot, "projects/a/keep.txt", "keep", 9_000_000);
    await pullPrefix(store, localRoot, "projects/a/");
    put(localRoot, "projects/a/timeline.json", "{}");
    put(localRoot, "projects/a/keep.txt", "keep but edited", Date.now());
    const r = await pushPrefix(store, localRoot, "projects/a/");
    expect(r.transferred).toBe(2);
    expect(read(remoteRoot, "projects/a/keep.txt")).toBe("keep but edited");
  });

  it("returns zero files for a prefix that does not exist locally", async () => {
    expect(await pushPrefix(store, localRoot, "projects/none/")).toEqual({ files: 0, transferred: 0, bytes: 0 });
  });
});

describe("single files", () => {
  it("pulls one exact key such as characters.json", async () => {
    put(remoteRoot, "characters.json", "{}", 9_000_000);
    const r = await pullPrefix(store, localRoot, "characters.json");
    expect(r.transferred).toBe(1);
    expect(read(localRoot, "characters.json")).toBe("{}");
  });
});
