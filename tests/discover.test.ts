import { describe, expect, it } from "vitest";
import {
  detectPlatform, normalizeApify, normalizeYoutubeApi, normalizeYtdlp, parseIsoDuration, parseSourceInput, trendingScore,
} from "../src/discover/normalize";

describe("detectPlatform", () => {
  it.each([
    ["https://www.youtube.com/watch?v=abc", "youtube"], ["https://youtu.be/abc", "youtube"], ["https://youtube.com/shorts/abc", "youtube"],
    ["https://www.instagram.com/reel/Cx1/", "instagram"], ["https://www.tiktok.com/@a/video/123", "tiktok"],
    ["http://127.0.0.1:8000/a.mp4", "other"],
  ])("%s -> %s", (url, p) => expect(detectPlatform(url)).toBe(p));
  it("rejects things that are not URLs", () => expect(detectPlatform("hello world")).toBeNull());
});

describe("parseSourceInput", () => {
  it.each([
    ["https://www.youtube.com/@GeoNews", { platform: "youtube", handle: "@GeoNews" }],
    ["https://www.youtube.com/channel/UCabc123", { platform: "youtube", handle: "UCabc123" }],
    ["https://www.instagram.com/some.creator/", { platform: "instagram", handle: "some.creator" }],
    ["https://www.tiktok.com/@funny_pk", { platform: "tiktok", handle: "@funny_pk" }],
  ])("reads %s", (input, want) => expect(parseSourceInput(input)).toMatchObject(want));
  it("takes a bare handle with a given platform", () => expect(parseSourceInput("@funny_pk", "tiktok")).toMatchObject({ platform: "tiktok", handle: "@funny_pk" }));
  it("returns null for a link that is not a channel", () => expect(parseSourceInput("https://www.youtube.com/watch?v=abc")).toBeNull());
  it("returns null for a bare handle with no platform", () => expect(parseSourceInput("somebody")).toBeNull());
});

describe("normalizeYtdlp", () => {
  it("maps a full yt-dlp entry", () => {
    const c = normalizeYtdlp({
      id: "abc", title: "T", view_count: 1200, like_count: 30, duration: 45.5, upload_date: "20261120",
      thumbnail: "https://i/x.jpg", webpage_url: "https://www.youtube.com/watch?v=abc", extractor_key: "Youtube",
    });
    expect(c).toMatchObject({ platform: "youtube", platformVideoId: "abc", title: "T", views: 1200, likes: 30, durationSec: 45.5, url: "https://www.youtube.com/watch?v=abc", thumbnailUrl: "https://i/x.jpg" });
    expect(c!.postedAt?.toISOString().slice(0, 10)).toBe("2026-11-20");
  });
  it("uses a timestamp when there is no upload_date", () => {
    expect(normalizeYtdlp({ id: "1", title: "t", timestamp: 1700000000, webpage_url: "https://www.tiktok.com/@a/video/1", extractor_key: "TikTok" })!.postedAt?.getTime()).toBe(1700000000000);
  });
  it("falls back to the largest thumbnail", () => {
    expect(normalizeYtdlp({ id: "1", title: "t", url: "https://youtu.be/1", thumbnails: [{ url: "a", width: 10 }, { url: "b", width: 99 }], extractor_key: "Youtube" })!.thumbnailUrl).toBe("b");
  });
  it("returns null without an id or url", () => expect(normalizeYtdlp({ title: "x" })).toBeNull());
});

describe("YouTube API", () => {
  it("parses ISO durations", () => {
    expect(parseIsoDuration("PT1M30S")).toBe(90);
    expect(parseIsoDuration("PT1H2M3S")).toBe(3723);
    expect(parseIsoDuration("PT45S")).toBe(45);
    expect(parseIsoDuration("P0D")).toBe(0);
  });
  it("maps videos.list items", () => {
    const [c] = normalizeYoutubeApi({ items: [{ id: "v1", snippet: { title: "Hi", publishedAt: "2026-11-20T10:00:00Z", thumbnails: { high: { url: "https://t/h.jpg" } } }, statistics: { viewCount: "5000", likeCount: "70" }, contentDetails: { duration: "PT30S" } }] });
    expect(c).toMatchObject({ platform: "youtube", platformVideoId: "v1", title: "Hi", views: 5000, likes: 70, durationSec: 30, url: "https://www.youtube.com/watch?v=v1", thumbnailUrl: "https://t/h.jpg" });
  });
  it("copes with hidden counts", () => {
    const [c] = normalizeYoutubeApi({ items: [{ id: "v2", snippet: { title: "x" }, statistics: {}, contentDetails: {} }] });
    expect(c!.views).toBeNull();
  });
});

describe("normalizeApify", () => {
  it("maps an Instagram reel item", () => {
    const c = normalizeApify({ id: "9", shortCode: "Cx1", url: "https://www.instagram.com/reel/Cx1/", caption: "cap", likesCount: 10, videoPlayCount: 900, videoDuration: 12.3, timestamp: "2026-11-21T08:00:00.000Z", displayUrl: "https://d/x.jpg" }, "instagram");
    expect(c).toMatchObject({ platform: "instagram", platformVideoId: "Cx1", views: 900, likes: 10, durationSec: 12.3, thumbnailUrl: "https://d/x.jpg" });
  });
  it("maps a TikTok item", () => {
    const c = normalizeApify({ id: "77", webVideoUrl: "https://www.tiktok.com/@a/video/77", text: "t", playCount: 5000, diggCount: 400, videoMeta: { duration: 20, coverUrl: "https://c/x.jpg" }, createTimeISO: "2026-11-22T00:00:00.000Z" }, "tiktok");
    expect(c).toMatchObject({ platform: "tiktok", platformVideoId: "77", views: 5000, likes: 400, durationSec: 20, thumbnailUrl: "https://c/x.jpg" });
  });
  it("returns null for an item without a link", () => expect(normalizeApify({ id: "1" }, "tiktok")).toBeNull());
});

describe("trendingScore", () => {
  const now = new Date("2026-11-27T00:00:00Z");
  it("is views per day", () => expect(trendingScore(1000, new Date("2026-11-25T00:00:00Z"), now)).toBe(500));
  it("treats anything under a day as one day", () => expect(trendingScore(1000, new Date("2026-11-26T20:00:00Z"), now)).toBe(1000));
  it("is 0 without views", () => expect(trendingScore(null, now, now)).toBe(0));
});
