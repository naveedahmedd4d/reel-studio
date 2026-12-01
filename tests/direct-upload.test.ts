import { describe, expect, it } from "vitest";
import { StoreFiles } from "../src/files";
import { finishDirectUpload, startDirectUpload } from "../src/uploads/direct";
import type { ObjectStore } from "../src/storage/types";

function memStore(signed = true) {
  const objs = new Map<string, Buffer>();
  const puts: { key: string; ttl: number; max?: number }[] = [];
  const store: ObjectStore = {
    list: async (p) => [...objs].filter(([k]) => k === p || k.startsWith(p)).map(([key, b]) => ({ key, size: b.length, modifiedMs: 1 })),
    download: async () => {}, upload: async () => {},
    delete: async (ks) => { ks.forEach((k) => objs.delete(k)); },
    read: async (k) => objs.get(k) ?? null,
    write: async (k, d) => { objs.set(k, d); },
    signedUrl: async (key, op, ttl, max) => { if (!signed) return null; puts.push({ key, ttl, ...(max ? { max } : {}) }); return `https://blob.test/${op}/${key}`; },
  };
  return { files: new StoreFiles(store), objs, puts };
}
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

describe("startDirectUpload", () => {
  it("returns null when the store cannot sign links (the app takes the file itself)", async () => {
    expect(await startDirectUpload(memStore(false).files, "r1", "clip", "G1.mp4")).toBeNull();
  });
  it("plans clips into incoming with a size limit", async () => {
    const m = memStore();
    const r = await startDirectUpload(m.files, "r1", "clip", "G1.mp4");
    expect(r).toEqual({ url: "https://blob.test/put/projects/r1/incoming/G1.mp4", key: "projects/r1/incoming/G1.mp4" });
    expect(m.puts[0]!.max).toBe(500_000_000);
  });
  it("plans an original video", async () => {
    const r = await startDirectUpload(memStore().files, "r1", "original", "my-clip.mp4");
    expect(r!.key).toBe("projects/r1/original/my-clip.mp4");
  });
  it("uploads a scene picture to a side name first", async () => {
    const r = await startDirectUpload(memStore().files, "r1", "scene", "G2.png");
    expect(r!.url).toBe("https://blob.test/put/projects/r1/scenes/G2.png.incoming");
  });
  it("refuses bad scene names and slugs", async () => {
    await expect(startDirectUpload(memStore().files, "r1", "scene", "evil.png")).rejects.toThrow();
    await expect(startDirectUpload(memStore().files, "../x", "clip", "a.mp4")).rejects.toThrow(/reel name/);
  });
});

describe("finishDirectUpload", () => {
  it("clip: reports the uploaded size, errors if nothing arrived", async () => {
    const m = memStore();
    await expect(finishDirectUpload(m.files, "r1", "clip", "G1.mp4")).rejects.toThrow(/not uploaded/);
    m.objs.set("projects/r1/incoming/G1.mp4", Buffer.alloc(7));
    expect(await finishDirectUpload(m.files, "r1", "clip", "G1.mp4")).toEqual({ key: "projects/r1/incoming/G1.mp4", bytes: 7 });
  });
  it("scene: keeps a real picture under its final name and drops other extensions", async () => {
    const m = memStore();
    m.objs.set("projects/r1/scenes/G1.jpg", Buffer.from([0xff, 0xd8, 0xff, 1]));
    m.objs.set("projects/r1/scenes/G1.png.incoming", PNG);
    const r = await finishDirectUpload(m.files, "r1", "scene", "G1.png");
    expect(r.key).toBe("projects/r1/scenes/G1.png");
    expect(m.objs.has("projects/r1/scenes/G1.png")).toBe(true);
    expect(m.objs.has("projects/r1/scenes/G1.png.incoming")).toBe(false);
    expect(m.objs.has("projects/r1/scenes/G1.jpg")).toBe(false);
  });
  it("scene: rejects a file that is not a picture of that type and removes it", async () => {
    const m = memStore();
    m.objs.set("projects/r1/scenes/G1.png.incoming", Buffer.from("not a picture at all"));
    await expect(finishDirectUpload(m.files, "r1", "scene", "G1.png")).rejects.toThrow(/real png/);
    expect(m.objs.has("projects/r1/scenes/G1.png.incoming")).toBe(false);
  });
});
