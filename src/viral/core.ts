import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { rankViral, type Ranked, type SocialPlatform } from "../discover/instagram";
import { normalizeApify } from "../discover/normalize";
import { apifyHashtagItems } from "../discover/providers";

export interface CollectInput {
  platform: SocialPlatform; hashtags: string[]; perHashtag: number; token: string; dataDir: string;
  minViews?: number; now?: Date; fetcher?: typeof fetch;
}
export interface Collected { itemCount: number; unreadable: boolean; ranked: Ranked[]; rawPath: string; listPath: string }

/**
 * ONE Apify run, then the work that follows it, shared by the command line and the daily job:
 * save the raw items first (the run is paid for), read them, rank by views per hour, save the ranking.
 */
export async function collectViral(i: CollectInput): Promise<Collected> {
  const now = i.now ?? new Date();
  const items = await apifyHashtagItems(i.token, i.platform, i.hashtags, i.perHashtag, i.fetcher);

  const dir = path.join(i.dataDir, "feeds");
  mkdirSync(dir, { recursive: true });
  const stamp = now.toISOString().slice(0, 10);
  const rawPath = path.join(dir, `${i.platform}-${stamp}-raw.json`);
  writeFileSync(rawPath, JSON.stringify(items, null, 2));

  const rows = items.flatMap((item) => { const c = normalizeApify(item, i.platform); return c ? [c] : []; });
  const ranked = rankViral(rows, now, i.minViews ?? 0);
  const listPath = path.join(dir, `${i.platform}-${stamp}.json`);
  writeFileSync(listPath, JSON.stringify({ date: stamp, hashtags: i.hashtags, count: ranked.length, videos: ranked }, null, 2));
  return { itemCount: items.length, unreadable: items.length > 0 && rows.length === 0, ranked, rawPath, listPath };
}
