import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { normalizeApify, normalizeYoutubeApi, normalizeYtdlp, type CandidateInput, type Platform } from "./normalize";

export const ytdlpBin = (): string => process.env.YTDLP_BIN ?? path.join(process.cwd(), "pipeline", ".venv", "bin", "yt-dlp");
export const ytdlpAvailable = (): boolean => existsSync(ytdlpBin());

export type Mode = "api" | "apify" | "ytdlp" | "manual";

/** How each platform will be read right now, from the keys in .env.local and the tools installed. */
export function capabilities(): Record<"youtube" | "instagram" | "tiktok", Mode> {
  const dl = ytdlpAvailable();
  return {
    youtube: process.env.YOUTUBE_API_KEY ? "api" : dl ? "ytdlp" : "manual",
    instagram: process.env.APIFY_TOKEN ? "apify" : dl ? "ytdlp" : "manual",
    tiktok: process.env.APIFY_TOKEN ? "apify" : dl ? "ytdlp" : "manual",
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
  return normalizeYoutubeApi((await getJson(`https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails&id=${ids.join(",")}&key=${key}`)) as never);
}

/** Most popular videos (region chart). Not tested against the live API (no key yet). */
export async function youtubeApiTrending(key: string, region: string, limit: number): Promise<CandidateInput[]> {
  return normalizeYoutubeApi((await getJson(`https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails&chart=mostPopular&regionCode=${region}&maxResults=${limit}&key=${key}`)) as never);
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

export type { Platform };
