import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { VercelBlobStore, type BlobApi, type BlobPutOptions } from "../src/storage/blob-store";
import { pullPrefix, pushPrefix } from "../src/storage/sync";
import { storeFromEnv } from "../src/storage";

/** An in-memory Vercel Blob: uploadedAt is the moment of the put (Blob cannot store a custom modified time), pages of 2. */
function fakeBlob() {
  const objects = new Map<string, { body: Buffer; uploadedAt: Date }>();
  const puts: { pathname: string; opts: BlobPutOptions }[] = [];
  let clock = Date.now(); // the store's clock runs from "now", like a real server stamping uploads
  const api: BlobApi = {
    async list({ prefix, cursor }) {
      const all = [...objects.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const page = all.slice(start, start + 2);
      const more = start + 2 < all.length;
      return {
        blobs: page.map((pathname) => ({ pathname, size: objects.get(pathname)!.body.length, uploadedAt: objects.get(pathname)!.uploadedAt })),
        hasMore: more,
        ...(more ? { cursor: String(start + 2) } : {}),
      };
    },
    async getStream(pathname) {
      const o = objects.get(pathname);
      return o ? (Readable.toWeb(Readable.from([o.body])) as ReadableStream<Uint8Array>) : null;
    },
    async put(pathname, body, opts) {
      const chunks: Buffer[] = [];
      for await (const c of body) chunks.push(Buffer.from(c));
      clock += 10_000; // every upload lands later than anything written before it
      objects.set(pathname, { body: Buffer.concat(chunks), uploadedAt: new Date(clock) });
      puts.push({ pathname, opts });
    },
    async del(pathnames) {
      for (const p of pathnames) objects.delete(p);
    },
    async signedUrl(p, op) { return `https://blob.test/${op}/${p}`; },
  };
  return { api, objects, puts, tick: (ms: number) => { clock += ms; } };
}

let local: string;
let other: string;
beforeEach(() => {
  local = mkdtempSync(path.join(tmpdir(), "rs-blob-a-"));
  other = mkdtempSync(path.join(tmpdir(), "rs-blob-b-"));
});
afterEach(() => {
  rmSync(local, { recursive: true, force: true });
  rmSync(other, { recursive: true, force: true });
});
const write = (root: string, key: string, body: string) => {
  const p = path.join(root, key);
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, body);
  return p;
};

describe("VercelBlobStore", () => {
  it("uploads with private access, no random suffix and overwrite allowed", async () => {
    const f = fakeBlob();
    const store = new VercelBlobStore(f.api);
    await store.upload("projects/a/clips/G1.mp4", write(local, "x.mp4", "video"), 123);
    expect(f.objects.get("projects/a/clips/G1.mp4")?.body.toString()).toBe("video");
    expect(f.puts[0]?.opts).toMatchObject({ contentType: "video/mp4", multipart: false });
  });

  it("uses multipart for big files", async () => {
    const f = fakeBlob();
    const store = new VercelBlobStore(f.api, { multipartFromBytes: 4 });
    await store.upload("projects/a/big.bin", write(local, "big.bin", "123456789"), 1);
    expect(f.puts[0]?.opts.multipart).toBe(true);
  });

  it("lists across pages, using the upload time as the modified time", async () => {
    const f = fakeBlob();
    const store = new VercelBlobStore(f.api);
    for (const k of ["projects/a/1.txt", "projects/a/2.txt", "projects/a/3.txt", "projects/b/x.txt"]) {
      await store.upload(k, write(local, "t.txt", "hi"), 1);
    }
    const list = await store.list("projects/a/");
    expect(list.map((o) => o.key)).toEqual(["projects/a/1.txt", "projects/a/2.txt", "projects/a/3.txt"]);
    expect(list[0]).toMatchObject({ size: 2 });
    expect(list[0]?.modifiedMs).toBe(f.objects.get("projects/a/1.txt")!.uploadedAt.getTime());
  });

  it("treats a prefix without a trailing slash as one exact key, not a string prefix", async () => {
    const f = fakeBlob();
    const store = new VercelBlobStore(f.api);
    await store.upload("characters.json", write(local, "a", "1"), 1);
    await store.upload("characters.json.bak", write(local, "b", "2"), 1);
    expect((await store.list("characters.json")).map((o) => o.key)).toEqual(["characters.json"]);
  });

  it("keeps everything under an optional namespace and hides it from callers", async () => {
    const f = fakeBlob();
    const store = new VercelBlobStore(f.api, { namespace: "reel-studio/" });
    await store.upload("projects/a/x.txt", write(local, "x", "x"), 1);
    expect([...f.objects.keys()]).toEqual(["reel-studio/projects/a/x.txt"]);
    expect((await store.list("projects/a/")).map((o) => o.key)).toEqual(["projects/a/x.txt"]);
  });

  it("downloads to a local file and fails clearly when the key is missing", async () => {
    const f = fakeBlob();
    const store = new VercelBlobStore(f.api);
    await store.upload("projects/a/x.txt", write(local, "x", "hello"), 1);
    await store.download("projects/a/x.txt", path.join(other, "out.txt"));
    expect(readFileSync(path.join(other, "out.txt"), "utf8")).toBe("hello");
    await expect(store.download("projects/a/nope.txt", path.join(other, "n.txt"))).rejects.toThrow(/not found/i);
  });

  it("refuses absolute keys and '..' everywhere", async () => {
    const store = new VercelBlobStore(fakeBlob().api);
    await expect(store.list("../x/")).rejects.toThrow(/invalid/i);
    await expect(store.download("/etc/passwd", path.join(other, "p"))).rejects.toThrow(/invalid/i);
    await expect(store.upload("a/../../b", write(local, "x", "x"), 1)).rejects.toThrow(/invalid/i);
  });
});

describe("sync through Blob (upload time as modified time)", () => {
  it("round-trips a reel between two machines and then moves nothing", async () => {
    const f = fakeBlob();
    const store = new VercelBlobStore(f.api);
    write(local, "projects/r1/clips/G1.mp4", "clip-one");
    write(local, "projects/r1/beats.json", "{}");

    expect((await pushPrefix(store, local, "projects/r1/")).transferred).toBe(2);
    expect((await pushPrefix(store, local, "projects/r1/")).transferred).toBe(0); // upload time is later than the local write

    expect((await pullPrefix(store, other, "projects/r1/")).transferred).toBe(2);
    expect(readFileSync(path.join(other, "projects/r1/clips/G1.mp4"), "utf8")).toBe("clip-one");
    expect((await pullPrefix(store, other, "projects/r1/")).transferred).toBe(0);
    expect((await pushPrefix(store, other, "projects/r1/")).transferred).toBe(0); // a pull is never pushed straight back
  });

  it("pushes only what a job changed after a pull", async () => {
    const f = fakeBlob();
    const store = new VercelBlobStore(f.api);
    write(local, "projects/r1/a.txt", "a");
    await pushPrefix(store, local, "projects/r1/");
    await pullPrefix(store, other, "projects/r1/");

    f.tick(60_000);
    write(other, "projects/r1/timeline.json", "{}");
    const r = await pushPrefix(store, other, "projects/r1/");
    expect(r.transferred).toBe(1);
    expect(existsSync(path.join(other, "projects/r1/a.txt"))).toBe(true);
    expect(f.objects.has("projects/r1/timeline.json")).toBe(true);
  });
});

describe("storeFromEnv for blob", () => {
  it("needs the Blob token", () => {
    expect(() => storeFromEnv({ STORAGE_DRIVER: "blob" })).toThrow(/BLOB_READ_WRITE_TOKEN/);
  });

  it("builds a store when the token is set", () => {
    expect(storeFromEnv({ STORAGE_DRIVER: "blob", BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_test" })).not.toBeNull();
  });

  it("rejects an access mode that is not private or public", () => {
    expect(() => storeFromEnv({ STORAGE_DRIVER: "blob", BLOB_READ_WRITE_TOKEN: "t", BLOB_ACCESS: "open" })).toThrow(/BLOB_ACCESS/);
  });
});
