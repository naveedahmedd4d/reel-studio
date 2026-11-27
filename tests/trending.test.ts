import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseSourceInput, parseTrendingHandle, viralScore } from "../src/discover/normalize";
import { trendingUrl, youtubeApiTrending } from "../src/discover/providers";
import { dueSourceIds } from "../src/discover/schedule";
import { applyEnvTexts, loadEnv, type EnvMap } from "../src/lib/env";

afterEach(() => vi.unstubAllGlobals());

describe("trending sources", () => {
  it.each([["trending:pk", "PK"], ["trending:PK", "PK"], [" trending:us ", "US"]])("reads %s", (input, region) =>
    expect(parseTrendingHandle(input)).toBe(region));
  it.each(["trending:", "trending:PAK", "trending:1", "@trending:PK", "PK", "trending:P K"])("rejects %j", (input) =>
    expect(parseTrendingHandle(input)).toBeNull());

  it("is followed as a youtube source without a channel link", () => {
    expect(parseSourceInput("trending:pk")).toEqual({ platform: "youtube", handle: "trending:PK", url: "https://www.youtube.com/feed/trending" });
  });
  it("does not break channel parsing", () => {
    expect(parseSourceInput("https://www.youtube.com/@GeoNews")).toMatchObject({ handle: "@GeoNews" });
    expect(parseSourceInput("@funny_pk", "tiktok")).toMatchObject({ handle: "@funny_pk" });
  });
});

describe("viralScore", () => {
  const now = new Date("2026-11-28T12:00:00Z");
  it("is views per hour", () => expect(viralScore(60_000, new Date("2026-11-28T06:00:00Z"), now)).toBe(10_000));
  it("treats anything under an hour as one hour", () => expect(viralScore(500, new Date("2026-11-28T11:59:30Z"), now)).toBe(500));
  it("ranks a fresh climber above an old giant", () => {
    const fresh = viralScore(60_000, new Date("2026-11-28T06:00:00Z"), now);
    const old = viralScore(1_000_000, new Date("2026-11-20T00:00:00Z"), now);
    expect(fresh).toBeGreaterThan(old);
  });
  it("is 0 without views or a date", () => {
    expect(viralScore(null, now, now)).toBe(0);
    expect(viralScore(1000, null, now)).toBe(0);
  });
});

describe("trendingUrl", () => {
  it("asks for the most popular chart of the region", () => {
    const u = new URL(trendingUrl("KEY", "pk", 50));
    expect(u.searchParams.get("chart")).toBe("mostPopular");
    expect(u.searchParams.get("regionCode")).toBe("PK");
    expect(u.searchParams.get("part")).toBe("snippet,statistics,contentDetails");
  });
  it.each([[0, "1"], [999, "50"], [20.7, "20"]])("clamps the limit %s to %s", (limit, want) =>
    expect(new URL(trendingUrl("K", "PK", limit)).searchParams.get("maxResults")).toBe(want));
  it("refuses a bad region instead of building a strange URL", () => {
    expect(() => trendingUrl("K", "PK&key=x", 10)).toThrow(/two-letter/);
    expect(() => trendingUrl("K", "", 10)).toThrow(/two-letter/);
  });
});

describe("youtubeApiTrending", () => {
  const ok = (body: unknown) => vi.fn(async (_url: string) => new Response(JSON.stringify(body), { status: 200 }));
  it("returns normalized candidates", async () => {
    const fetchMock = ok({ items: [{ id: "v1", snippet: { title: "Funny", publishedAt: "2026-11-28T06:00:00Z" }, statistics: { viewCount: "60000" }, contentDetails: { duration: "PT45S" } }] });
    vi.stubGlobal("fetch", fetchMock);
    const rows = await youtubeApiTrending("KEY", "PK", 50);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ platform: "youtube", platformVideoId: "v1", views: 60000, durationSec: 45 });
    expect(String(fetchMock.mock.calls[0]![0])).toContain("regionCode=PK");
  });
  it("shows the API's reason on failure but never the key", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "quotaExceeded" } }), { status: 403 })));
    const err = await youtubeApiTrending("SECRETKEY123", "PK", 50).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain("403");
    expect((err as Error).message).not.toContain("SECRETKEY123");
  });
});

describe("dueSourceIds", () => {
  const now = new Date("2026-11-28T12:00:00Z");
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
  it("picks never-synced and stale sources only", () => {
    const rows = [
      { id: 1, follow: true, lastSyncedAt: null },
      { id: 2, follow: true, lastSyncedAt: hoursAgo(21) },
      { id: 3, follow: true, lastSyncedAt: hoursAgo(5) },
    ];
    expect(dueSourceIds(rows, new Set(), now)).toEqual([1, 2]);
  });
  it("skips unfollowed sources and ones already queued", () => {
    const rows = [{ id: 1, follow: false, lastSyncedAt: null }, { id: 2, follow: true, lastSyncedAt: null }];
    expect(dueSourceIds(rows, new Set([2]), now)).toEqual([]);
  });
});

describe("env loading", () => {
  it("fills missing and empty values but never replaces a real one", () => {
    const env: EnvMap = { REAL: "keep", BLANK: "" };
    applyEnvTexts(env, ["REAL=other\nBLANK=filled\nONLY_LOCAL=a\n", "ONLY_LOCAL=b\nFROM_ENV=c\n"]);
    expect(env).toMatchObject({ REAL: "keep", BLANK: "filled", ONLY_LOCAL: "a", FROM_ENV: "c" });
  });
  it("lets an empty .env.local placeholder fall through to .env", () => {
    const env: EnvMap = {};
    applyEnvTexts(env, ["YOUTUBE_API_KEY=\n", "YOUTUBE_API_KEY=from-dot-env\n"]);
    expect(env.YOUTUBE_API_KEY).toBe("from-dot-env");
  });
  it("ignores empty values everywhere", () => {
    const env: EnvMap = {};
    applyEnvTexts(env, ["A=\n", "A=\n"]);
    expect(env.A).toBeUndefined();
  });
  it("reads .env.local first, then .env, from a folder", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "env-"));
    try {
      writeFileSync(path.join(dir, ".env.local"), "X=local\nKEY=\n");
      writeFileSync(path.join(dir, ".env"), "X=base\nKEY=secret-from-env\n");
      const env: EnvMap = {};
      loadEnv(dir, env);
      expect(env).toMatchObject({ X: "local", KEY: "secret-from-env" });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it("does nothing when neither file exists", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "env-"));
    try { const env: EnvMap = {}; loadEnv(dir, env); expect(env).toEqual({}); } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
