import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DirStore } from "../src/storage/dir-store";
import { LocalFiles, StoreFiles, filesFromEnv } from "../src/files";

const tmp = () => mkdtempSync(path.join(tmpdir(), "rs-files-"));
const impls = { local: () => new LocalFiles(tmp()), store: () => new StoreFiles(new DirStore(tmp())) };

describe.each(Object.entries(impls))("%s Files", (_n, make) => {
  it("writes and reads text and bytes; missing is null", async () => {
    const f = make();
    expect(await f.readText("projects/a/t.json")).toBeNull();
    expect(await f.exists("projects/a/t.json")).toBe(false);
    await f.writeText("projects/a/t.json", "héllo");
    expect(await f.readText("projects/a/t.json")).toBe("héllo");
    await f.writeBytes("projects/a/scenes/G1.png", Buffer.from([1, 2, 3]));
    expect([...(await f.readBytes("projects/a/scenes/G1.png"))!]).toEqual([1, 2, 3]);
    expect(await f.exists("projects/a/scenes/G1.png")).toBe(true);
  });
  it("lists a prefix and removes keys and prefixes", async () => {
    const f = make();
    await f.writeText("projects/a/x.txt", "1");
    await f.writeText("projects/a/sub/y.txt", "2");
    await f.writeText("projects/b/z.txt", "3");
    expect((await f.list("projects/a/")).map((o) => o.key)).toEqual(["projects/a/sub/y.txt", "projects/a/x.txt"]);
    await f.remove(["projects/a/x.txt", "projects/a/nope.txt"]);
    expect(await f.exists("projects/a/x.txt")).toBe(false);
    await f.removePrefix("projects/a/");
    expect(await f.list("projects/a/")).toEqual([]);
    expect(await f.exists("projects/b/z.txt")).toBe(true);
  });
  it("refuses keys that leave the data folder", async () => {
    const f = make();
    await expect(f.writeText("../evil", "x")).rejects.toThrow();
    await expect(f.readText("/etc/passwd")).rejects.toThrow();
  });
  it("has no signed links for a folder-backed setup", async () => {
    expect(await make().signedUrl("projects/a/x.mp4", "get", 60)).toBeNull();
  });
});

describe("filesFromEnv", () => {
  it("is local by default and needs a store for FILES_MODE=store", () => {
    const d = tmp();
    expect(filesFromEnv({}, d)).toBeInstanceOf(LocalFiles);
    expect(() => filesFromEnv({ FILES_MODE: "store" }, d)).toThrow(/STORAGE_DRIVER/);
    expect(filesFromEnv({ FILES_MODE: "store", STORAGE_DRIVER: "dir", STORAGE_DIR: d }, d)).toBeInstanceOf(StoreFiles);
    expect(() => filesFromEnv({ FILES_MODE: "weird" }, d)).toThrow(/FILES_MODE/);
    expect(existsSync(d)).toBe(true);
  });
});
