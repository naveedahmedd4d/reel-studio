import { describe, expect, it, vi } from "vitest";
import {
  DEFAULTS, DEFAULT_HASHTAGS, MAX_HASHTAGS, MAX_PER_HASHTAG, formatRanked, parseHashtags, parsePerHashtag, planRun, rankViral,
} from "../src/discover/instagram";
import { normalizeApify, type CandidateInput } from "../src/discover/normalize";
import { apifyHashtagItems } from "../src/discover/providers";

const now = new Date("2026-11-28T12:00:00Z");
const row = (id: string, views: number | null, postedAt: string | null, extra: Partial<CandidateInput> = {}): CandidateInput => ({
  platform: "instagram", platformVideoId: id, url: `https://www.instagram.com/reel/${id}/`, title: `caption ${id}`, views, likes: 1,
  durationSec: 10, postedAt: postedAt ? new Date(postedAt) : null, thumbnailUrl: null, ...extra,
});

describe("parseHashtags", () => {
  it("uses the Pakistani defaults when nothing is given", () => expect(parseHashtags(undefined)).toEqual(DEFAULT_HASHTAGS));
  it("cleans # signs, case, spaces and repeats", () => expect(parseHashtags("#Pakistan, lahore  #LAHORE")).toEqual(["pakistan", "lahore"]));
  it("accepts Urdu hashtags", () => expect(parseHashtags("پاکستان")).toEqual(["پاکستان"]));
  it.each(["bad tag!", "a-b", "x".repeat(61)])("rejects %j", (t) => expect(() => parseHashtags(t)).toThrow(/valid hashtag/));
  it("rejects an empty list", () => expect(() => parseHashtags(" , ")).toThrow(/no hashtags/));
  it("caps the number of hashtags so one run cannot get expensive", () =>
    expect(() => parseHashtags(Array.from({ length: MAX_HASHTAGS + 1 }, (_, i) => `t${i}`).join(","))).toThrow(/at most/));
});

describe("parsePerHashtag and planRun", () => {
  it("defaults to 40", () => expect(parsePerHashtag(undefined)).toBe(40));
  it.each(["0", "-1", "2.5", "abc", String(MAX_PER_HASHTAG + 1)])("rejects %s", (n) => expect(() => parsePerHashtag(n)).toThrow(/--per/));
  it("accepts the maximum", () => expect(parsePerHashtag(String(MAX_PER_HASHTAG))).toBe(MAX_PER_HASHTAG));
  it("plans hashtags x per as the most it will ask for", () => expect(planRun(["a", "b", "c"], 40).maxItems).toBe(120));
});

describe("rankViral", () => {
  it("puts a fresh climber above an old giant", () => {
    const out = rankViral([row("old", 1_000_000, "2026-11-20T00:00:00Z"), row("fresh", 60_000, "2026-11-28T06:00:00Z")], now);
    expect(out.map((r) => r.platformVideoId)).toEqual(["fresh", "old"]);
    expect(out[0]!.perHour).toBe(10_000);
  });
  it("lists a reel once even when several hashtags found it, keeping the larger view count", () => {
    const out = rankViral([row("a", 100, "2026-11-28T00:00:00Z"), row("a", 900, "2026-11-28T00:00:00Z")], now);
    expect(out).toHaveLength(1);
    expect(out[0]!.views).toBe(900);
  });
  it("drops items without views and ones under the minimum", () => {
    const out = rankViral([row("none", null, "2026-11-28T00:00:00Z"), row("zero", 0, "2026-11-28T00:00:00Z"), row("small", 10, "2026-11-28T00:00:00Z"), row("ok", 5000, "2026-11-28T00:00:00Z")], now, 1000);
    expect(out.map((r) => r.platformVideoId)).toEqual(["ok"]);
  });
  it("puts reels with no date last, not first", () => {
    const out = rankViral([row("nodate", 9_000_000, null), row("dated", 1000, "2026-11-28T06:00:00Z")], now);
    expect(out.map((r) => r.platformVideoId)).toEqual(["dated", "nodate"]);
  });
  it("is empty for no input", () => expect(rankViral([], now)).toEqual([]));
});

describe("formatRanked", () => {
  it("shows rate, views, age, owner, Pakistani mark, caption and link", () => {
    const out = formatRanked(rankViral([row("x1", 60_000, "2026-11-28T06:00:00Z", { channelTitle: "funny_pk", pakistani: true })], now), 5, now);
    expect(out).toContain("10K/h");
    expect(out).toContain("60K views");
    expect(out).toContain("6h old");
    expect(out).toContain("PK");
    expect(out).toContain("@funny_pk");
    expect(out).toContain("https://www.instagram.com/reel/x1/");
  });
  it("shows only the top N", () => {
    const rows = rankViral([row("a", 3000, "2026-11-28T06:00:00Z"), row("b", 2000, "2026-11-28T06:00:00Z"), row("c", 1000, "2026-11-28T06:00:00Z")], now);
    expect(formatRanked(rows, 2, now)).not.toContain("/reel/c/");
  });
});

describe("normalizeApify for Instagram", () => {
  it("reads the owner and judges Pakistani from the caption and name", () => {
    const c = normalizeApify({ shortCode: "Cx1", url: "https://www.instagram.com/reel/Cx1/", caption: "Lahore ki sair", ownerUsername: "lahore_vlogs", videoPlayCount: 900, timestamp: "2026-11-28T00:00:00.000Z" }, "instagram");
    expect(c).toMatchObject({ channelTitle: "lahore_vlogs", pakistani: true, views: 900 });
  });
  it("does not mark an unrelated reel as Pakistani", () => {
    const c = normalizeApify({ shortCode: "Cx2", url: "https://www.instagram.com/reel/Cx2/", caption: "dance challenge", ownerUsername: "someone", videoPlayCount: 5 }, "instagram");
    expect(c?.pakistani).toBe(false);
  });
});

describe("TikTok", () => {
  it("has its own default hashtags", () => {
    expect(parseHashtags(undefined, DEFAULTS.tiktok.hashtags)).toEqual(["pakistan", "pakistanitiktok", "lahore", "karachi"]);
    expect(parseHashtags(undefined)).toEqual(DEFAULTS.instagram.hashtags);
  });
  it("reads a TikTok item: views, owner, date, and judges Pakistani", () => {
    const c = normalizeApify({ id: "77", webVideoUrl: "https://www.tiktok.com/@lhr_comedy/video/77", text: "Lahore funny #fyp", playCount: 120000, diggCount: 9000,
      createTimeISO: "2026-11-28T06:00:00.000Z", videoMeta: { duration: 20 }, authorMeta: { name: "lhr_comedy" } }, "tiktok");
    expect(c).toMatchObject({ platform: "tiktok", views: 120000, channelTitle: "lhr_comedy", pakistani: true });
  });
  it("sends the TikTok actor's own input and still keeps the token in a header", async () => {
    const f = vi.fn(async (_u: string | URL | Request, _i?: RequestInit) => new Response("[]", { status: 200 }));
    await apifyHashtagItems("SECRETTOKEN", "tiktok", ["pakistan"], 25, f as unknown as typeof fetch);
    const [url, init] = f.mock.calls[0]!;
    expect(String(url)).toContain("tiktok-scraper");
    expect(String(url)).not.toContain("SECRETTOKEN");
    expect(JSON.parse(init!.body as string)).toMatchObject({ hashtags: ["pakistan"], resultsPerPage: 25, shouldDownloadVideos: false });
  });
});

describe("apifyHashtagItems", () => {
  const reply = (body: unknown, status = 200) => vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));

  it("makes one POST with the hashtags and limit, and keeps the token out of the URL", async () => {
    const f = reply([{ shortCode: "a" }]);
    const items = await apifyHashtagItems("SECRETTOKEN", "instagram", ["pakistan", "lahore"], 40, f as unknown as typeof fetch);
    expect(items).toEqual([{ shortCode: "a" }]);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0]!;
    expect(String(url)).not.toContain("SECRETTOKEN");
    expect((init!.headers as Record<string, string>).Authorization).toBe("Bearer SECRETTOKEN");
    expect(JSON.parse(init!.body as string)).toEqual({ hashtags: ["pakistan", "lahore"], resultsType: "reels", resultsLimit: 40 });
  });
  it("shows Apify's reason on failure but never the token", async () => {
    const f = reply({ error: { message: "insufficient credit" } }, 402);
    const err = await apifyHashtagItems("SECRETTOKEN", "instagram", ["pakistan"], 10, f as unknown as typeof fetch).catch((e: Error) => e);
    expect((err as Error).message).toContain("402");
    expect((err as Error).message).not.toContain("SECRETTOKEN");
  });
  it("refuses a reply that is not a list", async () => {
    await expect(apifyHashtagItems("T", "instagram", ["a"], 1, reply({ not: "a list" }) as unknown as typeof fetch)).rejects.toThrow(/not a list/);
  });
});
