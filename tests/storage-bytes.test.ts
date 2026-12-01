import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DirStore } from "../src/storage/dir-store";
import { VercelBlobStore, type BlobApi } from "../src/storage/blob-store";
import { Readable } from "node:stream";

function fake() {
  const objects = new Map<string, Buffer>();
  const api: BlobApi = {
    async list({ prefix }) {
      const keys = [...objects.keys()].filter((k) => k.startsWith(prefix));
      return { blobs: keys.map((pathname) => ({ pathname, size: objects.get(pathname)!.length, uploadedAt: new Date() })), hasMore: false };
    },
    async getStream(p) {
      const o = objects.get(p);
      return o ? (Readable.toWeb(Readable.from([o])) as ReadableStream<Uint8Array>) : null;
    },
    async put(p, body) {
      const chunks: Buffer[] = [];
      for await (const c of body) chunks.push(Buffer.from(c));
      objects.set(p, Buffer.concat(chunks));
    },
    async del(ps) { for (const p of ps) objects.delete(p); },
    async signedUrl(p, op, ttl) { return `https://blob.test/${op}/${p}?ttl=${ttl}`; },
  };
  return api;
}

const stores = {
  dir: () => new DirStore(mkdtempSync(path.join(tmpdir(), "rs-bytes-"))),
  blob: () => new VercelBlobStore(fake(), { namespace: "ns/" }),
};

describe.each(Object.entries(stores))("%s store read/write", (_n, make) => {
  it("round-trips bytes and reports missing as null", async () => {
    const s = make();
    expect(await s.read("projects/a/x.json")).toBeNull();
    await s.write("projects/a/x.json", Buffer.from('{"a":1}'), "application/json");
    expect((await s.read("projects/a/x.json"))!.toString()).toBe('{"a":1}');
  });
  it("rejects bad keys", async () => {
    const s = make();
    await expect(s.write("../x", Buffer.from("a"))).rejects.toThrow();
    await expect(s.read("/abs")).rejects.toThrow();
  });
});

describe("signed links", () => {
  it("blob store signs get and put links for the namespaced key", async () => {
    const s = new VercelBlobStore(fake(), { namespace: "ns/" });
    expect(await s.signedUrl("a/b.mp4", "get", 60)).toBe("https://blob.test/get/ns/a/b.mp4?ttl=60");
    expect(await s.signedUrl("a/b.mp4", "put", 300)).toContain("/put/ns/a/b.mp4");
  });
  it("dir store has none (the app serves the file itself)", async () => {
    expect(await stores.dir().signedUrl("a/b.mp4", "get", 60)).toBeNull();
  });
});
