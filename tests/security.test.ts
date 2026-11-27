import { describe, expect, it } from "vitest";
import {
  HttpError, assertLocalRequest, isServable, parseRange, safeFileName, safeResolve, slugify, SLUG_RE,
} from "../src/lib/security";

const h = (o: Record<string, string>) => new Headers(o);

describe("slugify", () => {
  it("makes a safe slug", () => expect(slugify("Pizza Night at Tehzeeb!")).toBe("pizza-night-at-tehzeeb"));
  it("always matches SLUG_RE", () => {
    for (const t of ["  ", "../../etc", "ÜÖ", "a".repeat(200), "--x--"]) expect(SLUG_RE.test(slugify(t))).toBe(true);
  });
});

describe("assertLocalRequest", () => {
  it("allows a same-origin browser request", () => {
    expect(() => assertLocalRequest(h({ host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "sec-fetch-site": "same-origin" }))).not.toThrow();
  });
  it("allows curl style requests with no browser headers", () => {
    expect(() => assertLocalRequest(h({ host: "localhost:3000" }))).not.toThrow();
  });
  it("rejects a cross-site browser request", () => {
    expect(() => assertLocalRequest(h({ host: "127.0.0.1:3000", origin: "https://evil.example", "sec-fetch-site": "cross-site" }))).toThrow(HttpError);
  });
  it("rejects a foreign Origin even without fetch metadata", () => {
    expect(() => assertLocalRequest(h({ host: "127.0.0.1:3000", origin: "https://evil.example" }))).toThrow(HttpError);
  });
  it("rejects a non-local Host (DNS rebinding)", () => {
    expect(() => assertLocalRequest(h({ host: "evil.example" }))).toThrow(HttpError);
  });
});

describe("safeResolve", () => {
  it("resolves inside the base", () => expect(safeResolve("/data", "projects/a/x.mp4")).toBe("/data/projects/a/x.mp4"));
  it.each(["../x", "/etc/passwd", "a/../../x", "projects/../../x"])("rejects %s", (k) => {
    expect(() => safeResolve("/data", k)).toThrow(HttpError);
  });
});

describe("safeFileName", () => {
  it("keeps a plain name", () => expect(safeFileName("G1.mp4")).toBe("G1.mp4"));
  it("drops any folder part", () => expect(safeFileName("../../evil/G2.mov")).toBe("G2.mov"));
  it("replaces odd characters", () => expect(safeFileName("my clip #3.mp4")).toBe("my clip _3.mp4"));
  it("rejects unsupported file types", () => expect(() => safeFileName("run.sh")).toThrow(HttpError));
});

describe("isServable", () => {
  it.each([
    "projects/pizza-night/renders/final-ur-v1.mp4", "projects/a/clips/scene01.mp4", "projects/a/analysis/contact.jpg",
    "out/office-skit-en.mp4", "Characters/naveed.jpg",
  ])("serves %s", (k) => expect(isServable(k)).toBe(true));
  it.each(["projects/a/transcript.txt", "characters.json", ".env.local", "projects/a/analysis/transcript.json", "projects/a/renders/../../x"])(
    "does not serve %s", (k) => expect(isServable(k)).toBe(false));
});

describe("parseRange", () => {
  it("reads a normal range", () => expect(parseRange("bytes=0-99", 1000)).toEqual({ start: 0, end: 99 }));
  it("reads an open-ended range", () => expect(parseRange("bytes=900-", 1000)).toEqual({ start: 900, end: 999 }));
  it("reads a suffix range", () => expect(parseRange("bytes=-100", 1000)).toEqual({ start: 900, end: 999 }));
  it("clamps the end to the file size", () => expect(parseRange("bytes=0-5000", 1000)).toEqual({ start: 0, end: 999 }));
  it("returns null when there is no header", () => expect(parseRange(null, 1000)).toBeNull());
  it("marks an unsatisfiable range invalid", () => expect(parseRange("bytes=2000-3000", 1000)).toBe("invalid"));
});
