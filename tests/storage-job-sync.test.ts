import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DirStore, withJobSync } from "../src/storage";

let remoteRoot: string;
let localRoot: string;
let store: DirStore;

const write = (root: string, key: string, body: string) => {
  const p = path.join(root, key);
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, body);
};

beforeEach(() => {
  remoteRoot = mkdtempSync(path.join(tmpdir(), "rs-remote-"));
  localRoot = mkdtempSync(path.join(tmpdir(), "rs-local-"));
  store = new DirStore(remoteRoot);
});
afterEach(() => {
  rmSync(remoteRoot, { recursive: true, force: true });
  rmSync(localRoot, { recursive: true, force: true });
});

describe("withJobSync", () => {
  it("pulls the reel before the job and pushes what the job wrote", async () => {
    write(remoteRoot, "projects/r1/clips/G1.mp4", "clip");
    let sawClip = "";
    await withJobSync(store, localRoot, "align", { reelSlug: "r1" }, async () => {
      sawClip = readFileSync(path.join(localRoot, "projects/r1/clips/G1.mp4"), "utf8");
      write(localRoot, "projects/r1/timeline.json", '{"ok":true}');
    });
    expect(sawClip).toBe("clip");
    expect(readFileSync(path.join(remoteRoot, "projects/r1/timeline.json"), "utf8")).toBe('{"ok":true}');
  });

  it("returns the job's own result", async () => {
    await expect(withJobSync(store, localRoot, "noop", {}, async () => 42)).resolves.toBe(42);
  });

  it("just runs the job when no store is configured (the Mac default)", async () => {
    write(localRoot, "projects/r1/a.txt", "a");
    let ran = false;
    await withJobSync(null, localRoot, "align", { reelSlug: "r1" }, async () => { ran = true; });
    expect(ran).toBe(true);
    expect(existsSync(path.join(remoteRoot, "projects"))).toBe(false);
  });

  it("does not push when the job fails, so a half-done job cannot overwrite good files", async () => {
    write(remoteRoot, "projects/r1/timeline.json", "good");
    await expect(
      withJobSync(store, localRoot, "build", { reelSlug: "r1" }, async () => {
        write(localRoot, "projects/r1/timeline.json", "corrupt!!");
        throw new Error("ffmpeg exited 1");
      }),
    ).rejects.toThrow("ffmpeg exited 1");
    expect(readFileSync(path.join(remoteRoot, "projects/r1/timeline.json"), "utf8")).toBe("good");
  });

  it("fails before running the job when the payload names an unsafe reel", async () => {
    let ran = false;
    await expect(withJobSync(store, localRoot, "align", { reelSlug: "../x" }, async () => { ran = true; })).rejects.toThrow(/slug/i);
    expect(ran).toBe(false);
  });

  it("reports what moved through the log callback", async () => {
    write(remoteRoot, "projects/r1/a.txt", "abc");
    const lines: string[] = [];
    await withJobSync(store, localRoot, "align", { reelSlug: "r1" }, async () => { write(localRoot, "projects/r1/b.txt", "de"); }, async (l) => { lines.push(l); });
    expect(lines.join("\n")).toMatch(/pulled 1 file/);
    expect(lines.join("\n")).toMatch(/pushed 1 file/);
  });
});
