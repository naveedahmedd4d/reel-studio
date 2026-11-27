import { viralScore, type CandidateInput } from "./normalize";

/** One run asks Apify for at most this many hashtags and this many reels per hashtag, so a mistake cannot run up a big bill. */
export const MAX_HASHTAGS = 6;
export const MAX_PER_HASHTAG = 100;
export type SocialPlatform = "instagram" | "tiktok";
export const DEFAULTS: Record<SocialPlatform, { hashtags: string[] }> = {
  instagram: { hashtags: ["pakistan", "lahore", "karachi", "pakistanireels"] },
  tiktok: { hashtags: ["pakistan", "pakistanitiktok", "lahore", "karachi"] },
};
export const DEFAULT_HASHTAGS = DEFAULTS.instagram.hashtags;

/** "Pakistan, #Lahore  karachi" -> ["pakistan", "lahore", "karachi"]: lower case, no #, letters/digits/underscore, no repeats. */
export function parseHashtags(input: string | undefined, defaults: string[] = DEFAULT_HASHTAGS): string[] {
  if (!input) return [...defaults];
  const tags = input.split(/[\s,]+/).map((t) => t.replace(/^#+/, "").toLowerCase()).filter(Boolean);
  const bad = tags.find((t) => !/^[\p{L}\p{N}_]{1,60}$/u.test(t));
  if (bad) throw new Error(`'${bad}' is not a valid hashtag (letters, digits and _ only)`);
  const unique = [...new Set(tags)];
  if (!unique.length) throw new Error("no hashtags given");
  if (unique.length > MAX_HASHTAGS) throw new Error(`at most ${MAX_HASHTAGS} hashtags per run (got ${unique.length})`);
  return unique;
}

export function parsePerHashtag(input: string | undefined, fallback = 40): number {
  if (input === undefined) return fallback;
  const n = Number(input);
  if (!Number.isInteger(n) || n < 1 || n > MAX_PER_HASHTAG) throw new Error(`--per must be a whole number from 1 to ${MAX_PER_HASHTAG}`);
  return n;
}

export interface RunPlan { hashtags: string[]; perHashtag: number; maxItems: number }

/** What a run will ask for, shown before anything is sent. */
export const planRun = (hashtags: string[], perHashtag: number): RunPlan => ({ hashtags, perHashtag, maxItems: hashtags.length * perHashtag });

export interface Ranked extends CandidateInput { perHour: number }

/**
 * Videos only (they need a view count), at least `minViews`, one entry per reel even if several hashtags found it,
 * best "viral now" (views per hour) first.
 */
export function rankViral(rows: CandidateInput[], now = new Date(), minViews = 0): Ranked[] {
  const best = new Map<string, Ranked>();
  for (const r of rows) {
    if (!r.views || r.views < minViews) continue;
    const key = `${r.platform}:${r.platformVideoId}`;
    const ranked = { ...r, perHour: viralScore(r.views, r.postedAt, now) };
    const seen = best.get(key);
    if (!seen || ranked.views! > seen.views!) best.set(key, ranked);
  }
  return [...best.values()].sort((a, b) => b.perHour - a.perHour || (b.views ?? 0) - (a.views ?? 0));
}

const compact = (n: number | null) => (n == null ? "?" : new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n));

export function formatRanked(rows: Ranked[], top: number, now = new Date()): string {
  return rows.slice(0, top).map((r, i) => {
    const hours = r.postedAt ? Math.round((now.getTime() - r.postedAt.getTime()) / 3_600_000) : null;
    const who = r.channelTitle ? `@${r.channelTitle}` : "";
    const pk = r.pakistani ? " PK" : "";
    return `${String(i + 1).padStart(2)}. ${compact(r.perHour).padStart(6)}/h ${compact(r.views).padStart(6)} views ${hours == null ? "date?" : `${hours}h old`}${pk}  ${who}\n    ${(r.title ?? "").replace(/\s+/g, " ").slice(0, 70)}\n    ${r.url}`;
  }).join("\n");
}
