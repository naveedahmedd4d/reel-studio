import { getApifyToken } from "../llm/runtime";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { channelIdsOf, normalizeApify, normalizeYoutubeApi, normalizeYtdlp, type CandidateInput, type Platform } from "./normalize";

export const ytdlpBin = (): string => process.env.YTDLP_BIN ?? path.join(/* turbopackIgnore: true */ process.cwd(), "pipeline", ".venv", "bin", "yt-dlp");
export const ytdlpAvailable = (): boolean => existsSync(ytdlpBin());

export type Mode = "api" | "apify" | "ytdlp" | "manual";

/** How each platform will be read right now, from the keys in .env.local and the tools installed. */
export function capabilities(): Record<"youtube" | "instagram" | "tiktok", Mode> {
  const dl = ytdlpAvailable();
  return {
    youtube: process.env.YOUTUBE_API_KEY ? "api" : dl ? "ytdlp" : "manual",
    instagram: getApifyToken() ? "apify" : dl ? "ytdlp" : "manual",
    tiktok: getApifyToken() ? "apify" : dl ? "ytdlp" : "manual",
  };
}

/** Run yt-dlp and return stdout. Errors carry the last lines of stderr so the UI can show why. */
export function runYtdlp(args: string[], timeoutMs = 180_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const c = spawn(ytdlpBin(), args);
    let out = "", err = "";
    const timer = setTimeout(() => { c.kill("SIGKILL"); reject(new Error("yt-dlp timed out")); }, timeoutMs);
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (err += d));
    c.on("error", (e) => { clearTimeout(timer); reject(e); });
    c.on("close", (code) => {
      clearTimeout(timer);
      code === 0 ? resolve(out) : reject(new Error(`yt-dlp failed: ${err.trim().split("\n").slice(-2).join(" ").slice(0, 300)}`));
    });
  });
}

export async function ytdlpMetadata(url: string): Promise<CandidateInput> {
  const e = JSON.parse(await runYtdlp(["-J", "--no-playlist", "--no-warnings", url])) as Record<string, unknown>;
  const c = normalizeYtdlp(e);
  if (!c) throw new Error("could not read that video's details");
  return c;
}

export async function ytdlpList(url: string, limit: number): Promise<CandidateInput[]> {
  const res = JSON.parse(await runYtdlp(["-J", "--flat-playlist", "--no-warnings", "--extractor-args", "youtubetab:approximate_date", "--playlist-end", String(limit), url])) as { entries?: Record<string, unknown>[] };
  return (res.entries ?? []).flatMap((e) => { const c = normalizeYtdlp(e); return c ? [c] : []; });
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`request failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

/** Recent uploads of a YouTube channel through the official Data API. Not tested against the live API (no key yet). */
export async function youtubeApiChannel(handle: string, key: string, limit: number): Promise<CandidateInput[]> {
  const q = handle.startsWith("@") ? `forHandle=${encodeURIComponent(handle)}` : `id=${encodeURIComponent(handle)}`;
  const ch = (await getJson(`https://www.googleapis.com/youtube/v3/channels?part=contentDetails&${q}&key=${key}`)) as { items?: { contentDetails?: { relatedPlaylists?: { uploads?: string } } }[] };
  const uploads = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) throw new Error(`YouTube channel '${handle}' not found`);
  const list = (await getJson(`https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&maxResults=${limit}&playlistId=${uploads}&key=${key}`)) as { items?: { contentDetails?: { videoId?: string } }[] };
  const ids = (list.items ?? []).flatMap((i) => (i.contentDetails?.videoId ? [i.contentDetails.videoId] : []));
  if (!ids.length) return [];
  return withChannelCountries(key, (await getJson(`https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails&id=${ids.join(",")}&key=${key}`)) as VideosList);
}

type VideosList = Parameters<typeof normalizeYoutubeApi>[0];

/** Channel id -> two-letter country, for the channels that set one (`channels.list`, about 1 quota unit per 50 channels). */
export async function youtubeChannelCountries(key: string, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 50) {
    const q = new URLSearchParams({ part: "snippet", id: ids.slice(i, i + 50).join(","), maxResults: "50", key });
    const res = (await getJson(`https://www.googleapis.com/youtube/v3/channels?${q}`)) as { items?: { id?: string; snippet?: { country?: string } }[] };
    for (const c of res.items ?? []) if (c.id && c.snippet?.country) out.set(c.id, c.snippet.country.toUpperCase());
  }
  return out;
}

/**
 * Candidates from a `videos.list` reply, with each channel's country filled in. If the country lookup fails
 * the videos are still returned, guessed from language, script and keywords only.
 */
async function withChannelCountries(key: string, res: VideosList): Promise<CandidateInput[]> {
  const countries = await youtubeChannelCountries(key, channelIdsOf(res)).catch(() => new Map<string, string>());
  return normalizeYoutubeApi(res, countries);
}

/** URL for the region chart (`videos.list`, chart=mostPopular). One call costs about 1 quota unit. */
export function trendingUrl(key: string, region: string, limit: number): string {
  if (!/^[A-Za-z]{2}$/.test(region)) throw new Error(`'${region}' is not a two-letter region code`);
  const q = new URLSearchParams({
    part: "snippet,statistics,contentDetails", chart: "mostPopular", regionCode: region.toUpperCase(),
    maxResults: String(Math.min(50, Math.max(1, Math.floor(limit)))), key,
  });
  return `https://www.googleapis.com/youtube/v3/videos?${q}`;
}

/** Most popular videos in a region through the official API (what YouTube's own Trending shows). */
export async function youtubeApiTrending(key: string, region: string, limit: number): Promise<CandidateInput[]> {
  return withChannelCountries(key, (await getJson(trendingUrl(key, region, limit))) as VideosList);
}

const ACTOR: Record<"instagram" | "tiktok", string> = {
  instagram: process.env.APIFY_INSTAGRAM_ACTOR ?? "apify~instagram-reel-scraper",
  tiktok: process.env.APIFY_TIKTOK_ACTOR ?? "clockworks~tiktok-scraper",
};

/** Profile videos through an Apify actor. Actor ids and inputs come from Apify's docs and are untested without a token. */
export async function apifyProfile(platform: "instagram" | "tiktok", handle: string, token: string, limit: number): Promise<CandidateInput[]> {
  const input = platform === "instagram"
    ? { username: [handle.replace(/^@/, "")], resultsLimit: limit }
    : { profiles: [handle.replace(/^@/, "")], resultsPerPage: limit };
  const res = await fetch(`https://api.apify.com/v2/acts/${ACTOR[platform]}/run-sync-get-dataset-items?token=${token}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal: AbortSignal.timeout(280_000),
  });
  if (!res.ok) throw new Error(`apify failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const items = (await res.json()) as Record<string, unknown>[];
  return items.flatMap((i) => { const c = normalizeApify(i, platform); return c ? [c] : []; });
}

const HASHTAG_ACTOR: Record<"instagram" | "tiktok", string> = {
  instagram: process.env.APIFY_INSTAGRAM_HASHTAG_ACTOR ?? "apify~instagram-hashtag-scraper",
  tiktok: process.env.APIFY_TIKTOK_ACTOR ?? "clockworks~tiktok-scraper",
};
const hashtagInput = (platform: "instagram" | "tiktok", hashtags: string[], per: number) => platform === "instagram"
  ? { hashtags, resultsType: "reels", resultsLimit: per }
  : { hashtags, resultsPerPage: per, shouldDownloadVideos: false, shouldDownloadCovers: false, shouldDownloadSubtitles: false };

/**
 * Recent Instagram reels or TikTok videos under some hashtags, in ONE Apify run (the actor's raw items, unchanged).
 * The token goes in a header, so it is never part of a URL or an error message. Untested against the live actor:
 * the caller saves the raw items so a paid run is never lost if a field name needs adjusting.
 */
export async function apifyHashtagItems(
  token: string, platform: "instagram" | "tiktok", hashtags: string[], perHashtag: number, fetcher: typeof fetch = fetch,
): Promise<Record<string, unknown>[]> {
  const res = await fetcher(`https://api.apify.com/v2/acts/${HASHTAG_ACTOR[platform]}/run-sync-get-dataset-items`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(hashtagInput(platform, hashtags, perHashtag)),
    signal: AbortSignal.timeout(290_000),
  });
  if (!res.ok) throw new Error(`apify failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const items = await res.json();
  if (!Array.isArray(items)) throw new Error("apify returned something that is not a list of items");
  return items as Record<string, unknown>[];
}

export type { Platform };
