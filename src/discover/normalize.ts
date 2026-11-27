export type Platform = "youtube" | "instagram" | "tiktok" | "other";

export interface CandidateInput {
  platform: Platform;
  platformVideoId: string;
  url: string;
  title: string | null;
  views: number | null;
  likes: number | null;
  durationSec: number | null;
  postedAt: Date | null;
  thumbnailUrl: string | null;
  /** Filled by the YouTube API path; other providers leave these out. */
  channelTitle?: string | null;
  channelCountry?: string | null;
  language?: string | null;
  /** Our best guess that this is Pakistani content (see `classifyPakistani`). */
  pakistani?: boolean | null;
}

// Letters used in Urdu but not in Arabic or Persian: so a plain Arabic or Persian title does not count.
const URDU_LETTERS = /[ٹڈڑںھےۓ]/;
const PAKISTAN_WORDS = /\b(pakistan|pakistani|pak\b|lahore|karachi|islamabad|peshawar|quetta|multan|faisalabad|punjabi|sindhi|saraiki|pashto|urdu)\b/i;

/**
 * Best guess that a video is Pakistani, in order of trust:
 * the channel's own country, the video's language, Urdu letters in the title or channel name, Pakistani place or language words.
 * A channel that set a different country (India, US...) is not Pakistani unless it writes Urdu.
 * Roman-Urdu titles from a channel with no country set cannot be told apart, so they come out false.
 */
export function classifyPakistani(i: { title?: string | null; channelTitle?: string | null; channelCountry?: string | null; language?: string | null }): boolean {
  const text = `${i.title ?? ""} ${i.channelTitle ?? ""}`;
  const country = i.channelCountry?.toUpperCase() ?? null;
  const lang = i.language?.toLowerCase() ?? "";
  if (country === "PK") return true;
  if (URDU_LETTERS.test(text) || lang.startsWith("ur")) return true;
  if (country) return false;
  return PAKISTAN_WORDS.test(text);
}

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const date = (v: unknown): Date | null => {
  const d = typeof v === "string" || typeof v === "number" ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

export function detectPlatform(input: string): Platform | null {
  let host: string;
  try { host = new URL(input).hostname.toLowerCase().replace(/^www\.|^m\./, ""); } catch { return null; }
  if (host === "youtube.com" || host === "youtu.be" || host.endsWith(".youtube.com")) return "youtube";
  if (host === "instagram.com" || host.endsWith(".instagram.com")) return "instagram";
  if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return "tiktok";
  return "other";
}

export interface SourceRef { platform: Platform; handle: string; url: string }

/**
 * A "trending" source is a followed region chart rather than a channel, stored as the handle `trending:PK`.
 * It reuses the `sources` table, so it needs no database change.
 */
export const TRENDING_PREFIX = "trending:";

/** `trending:pk` -> "PK"; anything else (including bad region codes) -> null. */
export function parseTrendingHandle(handle: string): string | null {
  const m = /^trending:([A-Za-z]{2})$/.exec(handle.trim());
  return m ? m[1]!.toUpperCase() : null;
}

/** A channel or profile link (or a bare handle plus a platform) -> the source to follow. */
export function parseSourceInput(input: string, platform?: Platform): SourceRef | null {
  const text = input.trim();
  const region = parseTrendingHandle(text);
  if (region) return { platform: "youtube", handle: `${TRENDING_PREFIX}${region}`, url: "https://www.youtube.com/feed/trending" };
  if (!text.includes("/") && !text.includes(".") || /^@/.test(text)) {
    if (!platform || platform === "other") return null;
    const handle = platform === "instagram" ? text.replace(/^@/, "") : text.startsWith("@") ? text : `@${text}`;
    return text ? { platform, handle, url: sourceUrl(platform, handle) } : null;
  }
  const p = detectPlatform(text);
  if (!p || p === "other") return null;
  const path = new URL(text).pathname.split("/").filter(Boolean);
  if (p === "youtube") {
    if (path[0]?.startsWith("@")) return { platform: p, handle: path[0], url: sourceUrl(p, path[0]) };
    if (path[0] === "channel" && path[1]) return { platform: p, handle: path[1], url: sourceUrl(p, path[1]) };
    if ((path[0] === "c" || path[0] === "user") && path[1]) return { platform: p, handle: path[1], url: sourceUrl(p, path[1]) };
    return null;
  }
  if (p === "tiktok") return path[0]?.startsWith("@") && path.length === 1 ? { platform: p, handle: path[0], url: sourceUrl(p, path[0]) } : null;
  const reserved = new Set(["reel", "reels", "p", "tv", "stories", "explore", "accounts"]);
  return path[0] && !reserved.has(path[0]) && path.length <= 2 ? { platform: p, handle: path[0], url: sourceUrl(p, path[0]) } : null;
}

export function sourceUrl(platform: Platform, handle: string): string {
  if (platform === "youtube") return handle.startsWith("@") ? `https://www.youtube.com/${handle}/videos` : `https://www.youtube.com/channel/${handle}/videos`;
  if (platform === "tiktok") return `https://www.tiktok.com/${handle}`;
  return `https://www.instagram.com/${handle}/reels/`;
}

const EXTRACTOR: Record<string, Platform> = { youtube: "youtube", youtubetab: "youtube", instagram: "instagram", tiktok: "tiktok", tiktokuser: "tiktok" };

/** One yt-dlp JSON entry (full or flat) -> a candidate. */
export function normalizeYtdlp(e: Record<string, unknown>): CandidateInput | null {
  const url = str(e.webpage_url) ?? str(e.url) ?? str(e.original_url);
  const id = str(e.id);
  if (!url || !id) return null;
  const extractor = String(e.extractor_key ?? e.ie_key ?? "").toLowerCase();
  const platform = EXTRACTOR[extractor] ?? detectPlatform(url) ?? "other";
  const ud = str(e.upload_date);
  const postedAt = ud && /^\d{8}$/.test(ud) ? new Date(`${ud.slice(0, 4)}-${ud.slice(4, 6)}-${ud.slice(6, 8)}T00:00:00Z`) : date(typeof e.timestamp === "number" ? e.timestamp * 1000 : null);
  const thumbs = Array.isArray(e.thumbnails) ? (e.thumbnails as { url?: string; width?: number }[]).filter((t) => t.url).sort((a, b) => (b.width ?? 0) - (a.width ?? 0)) : [];
  const title = str(e.title) ?? str(e.description);
  const channelTitle = str(e.channel) ?? str(e.uploader);
  const language = str(e.language);
  return {
    platform, platformVideoId: id, url, title,
    views: num(e.view_count), likes: num(e.like_count), durationSec: num(e.duration), postedAt,
    thumbnailUrl: str(e.thumbnail) ?? thumbs[0]?.url ?? null,
    channelTitle, language, pakistani: classifyPakistani({ title, channelTitle, language }),
  };
}

export function parseIsoDuration(iso: string): number {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  return m ? Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0) : 0;
}

interface YtItem {
  id?: string;
  snippet?: {
    title?: string; publishedAt?: string; thumbnails?: Record<string, { url?: string }>;
    channelId?: string; channelTitle?: string; defaultAudioLanguage?: string; defaultLanguage?: string;
  };
  statistics?: { viewCount?: string; likeCount?: string };
  contentDetails?: { duration?: string };
}

/** The channel ids in a `videos.list` response, once each (to look their countries up). */
export function channelIdsOf(res: { items?: YtItem[] }): string[] {
  return [...new Set((res.items ?? []).flatMap((i) => (i.snippet?.channelId ? [i.snippet.channelId] : [])))];
}

/**
 * YouTube Data API `videos.list` response -> candidates. `countries` maps channel id -> its two-letter country
 * (from `channels.list`); without it the guess uses language, script and keywords only.
 */
export function normalizeYoutubeApi(res: { items?: YtItem[] }, countries: ReadonlyMap<string, string> = new Map()): CandidateInput[] {
  return (res.items ?? []).flatMap((i) => {
    if (!i.id) return [];
    const t = i.snippet?.thumbnails;
    const channelTitle = i.snippet?.channelTitle ?? null;
    const channelCountry = (i.snippet?.channelId && countries.get(i.snippet.channelId)) || null;
    const language = i.snippet?.defaultAudioLanguage ?? i.snippet?.defaultLanguage ?? null;
    const title = i.snippet?.title ?? null;
    return [{
      platform: "youtube" as const, platformVideoId: i.id, url: `https://www.youtube.com/watch?v=${i.id}`,
      title, views: num(i.statistics?.viewCount), likes: num(i.statistics?.likeCount),
      durationSec: i.contentDetails?.duration ? parseIsoDuration(i.contentDetails.duration) : null,
      postedAt: date(i.snippet?.publishedAt), thumbnailUrl: t?.maxres?.url ?? t?.high?.url ?? t?.medium?.url ?? t?.default?.url ?? null,
      channelTitle, channelCountry, language, pakistani: classifyPakistani({ title, channelTitle, channelCountry, language }),
    }];
  });
}

/** Apify scraper output (field names differ per actor, so this reads the common ones). Untested against live actors. */
export function normalizeApify(item: Record<string, unknown>, platform: "instagram" | "tiktok"): CandidateInput | null {
  const meta = (item.videoMeta ?? {}) as Record<string, unknown>;
  const url = str(item.webVideoUrl) ?? str(item.url) ?? str(item.postUrl);
  const id = str(item.shortCode) ?? str(item.id);
  if (!url || !id) return null;
  const title = str(item.caption) ?? str(item.text);
  const channelTitle = str(item.ownerUsername) ?? str(item.ownerFullName) ?? str((item.authorMeta as Record<string, unknown> | undefined)?.name);
  return {
    channelTitle, pakistani: classifyPakistani({ title, channelTitle }),
    platform, platformVideoId: id, url, title,
    views: num(item.videoPlayCount) ?? num(item.playsCount) ?? num(item.playCount) ?? num(item.videoViewCount),
    likes: num(item.likesCount) ?? num(item.diggCount),
    durationSec: num(item.videoDuration) ?? num(meta.duration),
    postedAt: date(item.timestamp) ?? date(item.createTimeISO),
    thumbnailUrl: str(item.displayUrl) ?? str(meta.coverUrl) ?? str(item.thumbnailUrl),
  };
}

/** Views per hour since posting (anything under an hour counts as one hour): "viral right now". */
export function viralScore(views: number | null, postedAt: Date | null, now = new Date()): number {
  if (!views || !postedAt) return 0;
  return Math.round(views / Math.max(1, (now.getTime() - postedAt.getTime()) / 3_600_000));
}

/** Views per day since posting (anything under a day counts as one day). */
export function trendingScore(views: number | null, postedAt: Date | null, now = new Date()): number {
  if (!views) return 0;
  const days = postedAt ? Math.max(1, (now.getTime() - postedAt.getTime()) / 86_400_000) : 30;
  return Math.round(views / days);
}
