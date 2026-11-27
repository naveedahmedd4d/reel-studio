import { afterEach, describe, expect, it, vi } from "vitest";
import { channelIdsOf, classifyPakistani, normalizeYoutubeApi, normalizeYtdlp } from "../src/discover/normalize";
import { youtubeApiTrending, youtubeChannelCountries } from "../src/discover/providers";

afterEach(() => vi.unstubAllGlobals());

describe("classifyPakistani", () => {
  it("trusts a channel that says it is in Pakistan", () => {
    expect(classifyPakistani({ title: "Funny clip", channelTitle: "Some Channel", channelCountry: "PK" })).toBe(true);
    expect(classifyPakistani({ channelCountry: "pk" })).toBe(true);
  });

  it("treats an Urdu audio or default language as Pakistani", () => {
    expect(classifyPakistani({ title: "x", language: "ur" })).toBe(true);
    expect(classifyPakistani({ title: "x", language: "ur-PK" })).toBe(true);
  });

  it("spots Urdu letters in the title or channel name", () => {
    expect(classifyPakistani({ title: "امی کے کنگن" })).toBe(true);
    expect(classifyPakistani({ title: "Naat", channelTitle: "نعت ٹی وی" })).toBe(true);
  });

  it("does not take plain Arabic or Persian for Urdu", () => {
    expect(classifyPakistani({ title: "سورة الفاتحة" })).toBe(false);
    expect(classifyPakistani({ title: "سلام دنیا" })).toBe(false);
  });

  it("recognises Pakistani places and language words when the channel set no country", () => {
    expect(classifyPakistani({ title: "Lahore street food tour" })).toBe(true);
    expect(classifyPakistani({ title: "x", channelTitle: "Coke Studio Pakistan" })).toBe(true);
    expect(classifyPakistani({ title: "New Punjabi song" })).toBe(true);
  });

  it("rejects clearly foreign content", () => {
    expect(classifyPakistani({ title: "Avengers: Doomsday | Final Trailer", channelTitle: "Marvel Entertainment", channelCountry: "US" })).toBe(false);
    expect(classifyPakistani({ title: "Panchayat Season 5", channelTitle: "Prime Video India", channelCountry: "IN" })).toBe(false);
    expect(classifyPakistani({ title: "GTA 6 gameplay", channelTitle: "MrBeast Gaming" })).toBe(false);
  });

  it("lets a channel's own foreign country beat a keyword, unless it writes Urdu", () => {
    expect(classifyPakistani({ title: "Karachi Kings highlights", channelCountry: "GB" })).toBe(false);
    expect(classifyPakistani({ title: "کراچی کی سیر", channelCountry: "GB", channelTitle: "ٹی وی" })).toBe(true);
  });

  it("does not match words that merely contain 'pak' or 'urdu'", () => {
    expect(classifyPakistani({ title: "Pakora recipe", channelTitle: "Kitchen" })).toBe(false);
    expect(classifyPakistani({ title: "Burdur trip" })).toBe(false);
  });

  it("copes with missing fields", () => expect(classifyPakistani({})).toBe(false));
});

describe("YouTube API mapping", () => {
  const res = {
    items: [
      { id: "a", snippet: { title: "Funny", channelId: "C1", channelTitle: "Sheru Bhai", defaultAudioLanguage: "ur", publishedAt: "2026-11-28T00:00:00Z" } },
      { id: "b", snippet: { title: "Trailer", channelId: "C2", channelTitle: "Marvel", publishedAt: "2026-11-28T00:00:00Z" } },
      { id: "c", snippet: { title: "More", channelId: "C1", channelTitle: "Sheru Bhai" } },
    ],
  };

  it("lists each channel once", () => expect(channelIdsOf(res)).toEqual(["C1", "C2"]));

  it("adds channel, country, language and the guess to each candidate", () => {
    const [a, b] = normalizeYoutubeApi(res, new Map([["C1", "PK"], ["C2", "US"]]));
    expect(a).toMatchObject({ channelTitle: "Sheru Bhai", channelCountry: "PK", language: "ur", pakistani: true });
    expect(b).toMatchObject({ channelTitle: "Marvel", channelCountry: "US", language: null, pakistani: false });
  });

  it("still guesses without any country lookup", () => {
    const [a, b] = normalizeYoutubeApi(res);
    expect(a).toMatchObject({ channelCountry: null, pakistani: true });
    expect(b).toMatchObject({ channelCountry: null, pakistani: false });
  });
});

describe("yt-dlp mapping", () => {
  it("guesses from the title and channel name", () => {
    const c = normalizeYtdlp({ id: "1", title: "Lahore vlog", channel: "Local Tv", webpage_url: "https://www.youtube.com/watch?v=1", extractor_key: "Youtube" });
    expect(c).toMatchObject({ channelTitle: "Local Tv", pakistani: true });
  });
});

describe("channel country lookup", () => {
  const stub = (bodies: unknown[]) => {
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify(bodies.shift()), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };

  it("maps channel ids to upper-case country codes and skips channels without one", async () => {
    stub([{ items: [{ id: "C1", snippet: { country: "pk" } }, { id: "C2", snippet: {} }] }]);
    expect([...(await youtubeChannelCountries("KEY", ["C1", "C2"]))]).toEqual([["C1", "PK"]]);
  });

  it("asks 50 channels at a time", async () => {
    const f = stub([{ items: [] }, { items: [] }]);
    await youtubeChannelCountries("KEY", Array.from({ length: 60 }, (_, i) => `C${i}`));
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("trending still returns videos, guessed, when the country lookup fails", async () => {
    const videos = { items: [{ id: "v1", snippet: { title: "Lahore food", channelId: "C1", channelTitle: "Chan" }, statistics: { viewCount: "10" } }] };
    const f = vi.fn(async (url: string) => String(url).includes("/channels?")
      ? new Response("{}", { status: 500 }) : new Response(JSON.stringify(videos), { status: 200 }));
    vi.stubGlobal("fetch", f);
    const rows = await youtubeApiTrending("KEY", "PK", 50);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ channelCountry: null, pakistani: true });
  });
});
