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

/** A channel or profile link (or a bare handle plus a platform) -> the source to follow. */
export function parseSourceInput(input: string, platform?: Platform): SourceRef | null {
  const text = input.trim();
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
  return {
    platform, platformVideoId: id, url, title: str(e.title) ?? str(e.description),
    views: num(e.view_count), likes: num(e.like_count), durationSec: num(e.duration), postedAt,
    thumbnailUrl: str(e.thumbnail) ?? thumbs[0]?.url ?? null,
  };
}

export function parseIsoDuration(iso: string): number {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  return m ? Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0) : 0;
}

interface YtItem {
  id?: string;
  snippet?: { title?: string; publishedAt?: string; thumbnails?: Record<string, { url?: string }> };
  statistics?: { viewCount?: string; likeCount?: string };
  contentDetails?: { duration?: string };
}

/** YouTube Data API `videos.list` response -> candidates. */
export function normalizeYoutubeApi(res: { items?: YtItem[] }): CandidateInput[] {
  return (res.items ?? []).flatMap((i) => {
    if (!i.id) return [];
    const t = i.snippet?.thumbnails;
    return [{
      platform: "youtube" as const, platformVideoId: i.id, url: `https://www.youtube.com/watch?v=${i.id}`,
      title: i.snippet?.title ?? null, views: num(i.statistics?.viewCount), likes: num(i.statistics?.likeCount),
      durationSec: i.contentDetails?.duration ? parseIsoDuration(i.contentDetails.duration) : null,
      postedAt: date(i.snippet?.publishedAt), thumbnailUrl: t?.maxres?.url ?? t?.high?.url ?? t?.medium?.url ?? t?.default?.url ?? null,
    }];
  });
}

/** Apify scraper output (field names differ per actor, so this reads the common ones). Untested against live actors. */
export function normalizeApify(item: Record<string, unknown>, platform: "instagram" | "tiktok"): CandidateInput | null {
  const meta = (item.videoMeta ?? {}) as Record<string, unknown>;
  const url = str(item.webVideoUrl) ?? str(item.url) ?? str(item.postUrl);
  const id = str(item.shortCode) ?? str(item.id);
  if (!url || !id) return null;
  return {
    platform, platformVideoId: id, url, title: str(item.caption) ?? str(item.text),
    views: num(item.videoPlayCount) ?? num(item.playsCount) ?? num(item.playCount) ?? num(item.videoViewCount),
    likes: num(item.likesCount) ?? num(item.diggCount),
    durationSec: num(item.videoDuration) ?? num(meta.duration),
    postedAt: date(item.timestamp) ?? date(item.createTimeISO),
    thumbnailUrl: str(item.displayUrl) ?? str(meta.coverUrl) ?? str(item.thumbnailUrl),
  };
}

/** Views per day since posting (anything under a day counts as one day). */
export function trendingScore(views: number | null, postedAt: Date | null, now = new Date()): number {
  if (!views) return 0;
  const days = postedAt ? Math.max(1, (now.getTime() - postedAt.getTime()) / 86_400_000) : 30;
  return Math.round(views / days);
}
