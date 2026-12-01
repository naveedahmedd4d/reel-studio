import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { StoreFiles } from "../src/files";
import { serveStoreFile } from "../src/files/serve";
import { DirStore } from "../src/storage/dir-store";
import type { ObjectStore } from "../src/storage/types";

const mk = () => new StoreFiles(new DirStore(mkdtempSync(path.join(tmpdir(), "rs-serve-"))));

describe("serveStoreFile", () => {
  it("404s a missing file", async () => {
    expect((await serveStoreFile(mk(), "projects/a/clips/G1.mp4", null, false)).status).toBe(404);
  });
  it("streams bytes with a range when the store has no signed links", async () => {
    const f = mk();
    await f.writeBytes("projects/a/clips/G1.mp4", Buffer.from("0123456789"));
    const whole = await serveStoreFile(f, "projects/a/clips/G1.mp4", null, false);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("content-type")).toBe("video/mp4");
    expect(Buffer.from(await whole.arrayBuffer()).toString()).toBe("0123456789");
    const part = await serveStoreFile(f, "projects/a/clips/G1.mp4", "bytes=2-4", false);
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 2-4/10");
    expect(Buffer.from(await part.arrayBuffer()).toString()).toBe("234");
    expect((await serveStoreFile(f, "projects/a/clips/G1.mp4", "bytes=50-60", false)).status).toBe(416);
  });
  it("redirects to a signed link when the store makes one", async () => {
    const store: ObjectStore = {
      list: async (k) => [{ key: k, size: 3, modifiedMs: 1 }], download: async () => {}, upload: async () => {}, delete: async () => {},
      read: async () => null, write: async () => {}, signedUrl: async (k, op, ttl) => `https://blob.test/${op}/${k}?ttl=${ttl}`,
    };
    const r = await serveStoreFile(new StoreFiles(store), "projects/a/final/x.mp4", null, false);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("https://blob.test/get/projects/a/final/x.mp4?ttl=3600");
    expect(r.headers.get("cache-control")).toBe("no-store");
  });
});
