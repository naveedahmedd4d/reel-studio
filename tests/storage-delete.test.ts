import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DirStore } from "../src/storage/dir-store";
import { VercelBlobStore, type BlobApi } from "../src/storage/blob-store";
import { assertDeletablePrefix, planDelete } from "../src/storage/prune";
import type { ObjectInfo } from "../src/storage/types";

const obj = (key: string, size = 10): ObjectInfo => ({ key, size, modifiedMs: 1 });

describe("assertDeletablePrefix", () => {
  it("accepts one reel folder or one exact file inside a folder", () => {
    expect(() => assertDeletablePrefix("projects/office-skit/")).not.toThrow();
    expect(() => assertDeletablePrefix("projects/office-skit/clips/G1.mp4")).not.toThrow();
  });

  it("refuses prefixes that could wipe far more than one reel", () => {
    for (const p of ["", "/", "projects/", "projects", "audio/", "characters.json", "../projects/x/"]) {
      expect(() => assertDeletablePrefix(p), `prefix '${p}'`).toThrow(/refus|invalid/i);
    }
  });
});

describe("planDelete", () => {
  const all = [
    obj("projects/r1/clips/G1.mp4", 100),
    obj("projects/r1/clips/G2.mp4", 100),
    obj("projects/r1/renders/final.mp4", 500),
    obj("projects/r1/original/o.mp4", 900),
  ];

  it("selects everything under the prefix when nothing is kept", () => {
    const p = planDelete(all, "projects/r1/", []);
    expect(p.remove.map((o) => o.key)).toHaveLength(4);
    expect(p.kept).toHaveLength(0);
  });

  it("keeps the folders you name, relative to the prefix", () => {
    const p = planDelete(all, "projects/r1/", ["renders/", "original/"]);
    expect(p.remove.map((o) => o.key)).toEqual(["projects/r1/clips/G1.mp4", "projects/r1/clips/G2.mp4"]);
    expect(p.kept.map((o) => o.key)).toEqual(["projects/r1/renders/final.mp4", "projects/r1/original/o.mp4"]);
  });

  it("never selects a key outside the prefix, even if the listing returns one", () => {
    const p = planDelete([...all, obj("projects/r10/x.mp4")], "projects/r1/", []);
    expect(p.remove.map((o) => o.key)).not.toContain("projects/r10/x.mp4");
  });

  it("totals the bytes to remove", () => {
    expect(planDelete(all, "projects/r1/", ["renders/", "original/"]).removeBytes).toBe(200);
  });

  it("refuses a keep entry that tries to leave the prefix", () => {
    expect(() => planDelete(all, "projects/r1/", ["../r2/"])).toThrow(/keep/i);
    expect(() => planDelete(all, "projects/r1/", ["/etc"])).toThrow(/keep/i);
  });

  it("refuses an unsafe prefix before planning anything", () => {
    expect(() => planDelete(all, "projects/", [])).toThrow(/refus/i);
  });
});

describe("DirStore.delete", () => {
  let root: string;
  beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), "rs-del-")); });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const put = (key: string) => { const p = path.join(root, key); mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(p, "x"); };

  it("removes the listed keys and leaves the others", async () => {
    put("projects/a/1.txt"); put("projects/a/2.txt"); put("projects/b/3.txt");
    await new DirStore(root).delete(["projects/a/1.txt", "projects/a/2.txt"]);
    expect(existsSync(path.join(root, "projects/a/1.txt"))).toBe(false);
    expect(existsSync(path.join(root, "projects/b/3.txt"))).toBe(true);
  });

  it("does not fail on a key that is already gone", async () => {
    await expect(new DirStore(root).delete(["projects/a/nope.txt"])).resolves.toBeUndefined();
  });

  it("refuses keys that leave the store", async () => {
    await expect(new DirStore(root).delete(["../outside.txt"])).rejects.toThrow(/invalid/i);
  });
});

describe("VercelBlobStore.delete", () => {
  function fake() {
    const deleted: string[][] = [];
    const api: BlobApi = {
      list: async () => ({ blobs: [], hasMore: false }),
      getStream: async () => null as unknown as ReadableStream<Uint8Array>,
      put: async (_p: string, body: Readable) => { body.resume(); },
      del: async (pathnames: string[]) => { deleted.push(pathnames); },
      signedUrl: async (p: string) => p,
    };
    return { api, deleted };
  }

  it("deletes by pathname under the namespace", async () => {
    const f = fake();
    await new VercelBlobStore(f.api, { namespace: "reel-studio/" }).delete(["projects/a/1.txt"]);
    expect(f.deleted).toEqual([["reel-studio/projects/a/1.txt"]]);
  });

  it("deletes in batches of 100", async () => {
    const f = fake();
    await new VercelBlobStore(f.api).delete(Array.from({ length: 250 }, (_, i) => `projects/a/${i}.txt`));
    expect(f.deleted.map((b) => b.length)).toEqual([100, 100, 50]);
  });

  it("does nothing for an empty list", async () => {
    const f = fake();
    await new VercelBlobStore(f.api).delete([]);
    expect(f.deleted).toEqual([]);
  });

  it("refuses unsafe keys before calling Blob", async () => {
    const f = fake();
    await expect(new VercelBlobStore(f.api).delete(["a/../../b"])).rejects.toThrow(/invalid/i);
    expect(f.deleted).toEqual([]);
  });
});
