import { describe, expect, it } from "vitest";
import { childEnv, parseLocalArgs, preflight, prefixLines } from "../src/dev/local";

describe("parseLocalArgs", () => {
  it("defaults to the dev server on port 3000, files on this disk", () => {
    expect(parseLocalArgs([])).toEqual({ shared: false, prod: false, port: 3000, noWorker: false });
  });
  it("reads the flags", () => {
    expect(parseLocalArgs(["--shared", "--prod", "--port", "3100", "--no-worker"])).toEqual({ shared: true, prod: true, port: 3100, noWorker: true });
  });
  it("rejects an unknown flag or a bad port instead of ignoring it", () => {
    expect(() => parseLocalArgs(["--wat"])).toThrow(/--wat/);
    expect(() => parseLocalArgs(["--port", "abc"])).toThrow(/port/i);
    expect(() => parseLocalArgs(["--port", "99999"])).toThrow(/port/i);
  });
});

describe("childEnv", () => {
  const base = { PATH: "/bin", DATABASE_URL: "postgres://x", BLOB_READ_WRITE_TOKEN: "tok" };
  it("changes nothing for the plain disk mode", () => {
    expect(childEnv(base, { shared: false, prod: false, port: 3000, noWorker: false }, "web")).toEqual(base);
  });
  it("shared mode keeps files in the file store for both the website and the worker", () => {
    const web = childEnv(base, { shared: true, prod: false, port: 3000, noWorker: false }, "web");
    const worker = childEnv(base, { shared: true, prod: false, port: 3000, noWorker: false }, "worker");
    expect(web).toMatchObject({ STORAGE_DRIVER: "blob", FILES_MODE: "store" });
    expect(worker).toMatchObject({ STORAGE_DRIVER: "blob" });
    expect(worker.FILES_MODE).toBeUndefined();
  });
  it("never lets the cloud settings leak into a local run's own routing", () => {
    expect(childEnv({ ...base, CLOUD_WORKER_TOKEN: "t" }, { shared: false, prod: false, port: 3000, noWorker: false }, "web").CLOUD_WORKER_TOKEN).toBe("t");
  });
});

describe("preflight", () => {
  const ok = { hasDb: true, hasDataDir: true, tools: { ffmpeg: true, ytdlp: true, python: true }, shared: false, hasBlobToken: false, hasEncryptionKey: false };
  it("passes with everything in place", () => {
    expect(preflight(ok)).toEqual({ errors: [], warnings: [] });
  });
  it("stops without a database, and in disk mode without a data folder", () => {
    expect(preflight({ ...ok, hasDb: false }).errors.join(" ")).toMatch(/DATABASE_URL/);
    expect(preflight({ ...ok, hasDataDir: false }).errors.join(" ")).toMatch(/DATA_DIR/);
  });
  it("shared mode needs the Blob token, and warns about the encryption key", () => {
    const r = preflight({ ...ok, shared: true });
    expect(r.errors.join(" ")).toMatch(/BLOB_READ_WRITE_TOKEN/);
    expect(r.warnings.join(" ")).toMatch(/SETTINGS_ENCRYPTION_KEY/);
    expect(preflight({ ...ok, shared: true, hasBlobToken: true, hasEncryptionKey: true, hasDataDir: false })).toEqual({ errors: [], warnings: [] });
  });
  it("warns, but does not stop, when a media tool is missing", () => {
    const r = preflight({ ...ok, tools: { ffmpeg: false, ytdlp: false, python: true } });
    expect(r.errors).toEqual([]);
    expect(r.warnings.join(" ")).toMatch(/ffmpeg/);
    expect(r.warnings.join(" ")).toMatch(/yt-dlp/);
  });
});

describe("prefixLines", () => {
  it("labels every line, keeps partial lines for the next chunk, and skips blanks", () => {
    const out: string[] = [];
    const feed = prefixLines("web", (l) => out.push(l));
    feed("hello\nwor");
    feed("ld\n\nlast");
    feed.flush();
    expect(out).toEqual(["[web] hello", "[web] world", "[web] last"]);
  });
});
