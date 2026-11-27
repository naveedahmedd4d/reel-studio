import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import * as t from "../db/schema";
import { MAX_PER_HASHTAG, parseHashtags, type SocialPlatform } from "../discover/instagram";
import type { Db } from "../jobs/queue";
import { HttpError } from "../lib/security";
export { FREE_MONTHLY_CREDIT_USD, PRICE_PER_1000_USD, estimate, type Estimate } from "./estimate";

export const PLATFORMS: readonly SocialPlatform[] = ["tiktok", "instagram"];

/** Starting values: the small, cheap setting that fits Apify's free monthly credit. */
export const DEFAULTS: Record<SocialPlatform, { hashtags: string[]; perHashtag: number; runHour: number }> = {
  tiktok: { hashtags: ["pakistan", "lahore"], perHashtag: 10, runHour: 9 },
  instagram: { hashtags: ["pakistan", "lahore"], perHashtag: 10, runHour: 9 },
};

export interface ViralSettings {
  platform: SocialPlatform; enabled: boolean; hashtags: string[]; perHashtag: number; runHour: number;
  lastRunAt: Date | null; lastStatus: string | null; lastItems: number | null; lastNew: number | null;
}

/** True when today's run time has passed and no run has happened since it (also catches up after the app was off). */
export function isDue(now: Date, runHour: number, lastRunAt: Date | null): boolean {
  const scheduled = new Date(now);
  scheduled.setHours(runHour, 0, 0, 0);
  return now.getTime() >= scheduled.getTime() && (!lastRunAt || lastRunAt.getTime() < scheduled.getTime());
}

const body = z.object({
  enabled: z.boolean(),
  hashtags: z.string().max(300),
  perHashtag: z.number().int().min(1).max(MAX_PER_HASHTAG),
  runHour: z.number().int().min(0).max(23),
});
export interface SettingsInput { enabled: boolean; hashtags: string[]; perHashtag: number; runHour: number }

/** Check what the page sent. Bad numbers or hashtags become a 400 with a plain message. */
export function parseSettingsInput(raw: unknown): SettingsInput {
  const v = body.parse(raw);
  try {
    return { enabled: v.enabled, hashtags: parseHashtags(v.hashtags), perHashtag: v.perHashtag, runHour: v.runHour };
  } catch (e) {
    throw new HttpError(400, e instanceof Error ? e.message : "invalid hashtags");
  }
}

const fromRow = (r: typeof t.viralSettings.$inferSelect): ViralSettings => ({
  platform: r.platform as SocialPlatform, enabled: r.enabled, hashtags: (r.hashtags as string[]) ?? [], perHashtag: r.perHashtag, runHour: r.runHour,
  lastRunAt: r.lastRunAt, lastStatus: r.lastStatus, lastItems: r.lastItems, lastNew: r.lastNew,
});

/** Both platforms' settings, creating the default (Auto off) rows the first time. */
export async function loadSettings(db: Db): Promise<ViralSettings[]> {
  for (const p of PLATFORMS) {
    await db.insert(t.viralSettings).values({ platform: p, enabled: false, hashtags: DEFAULTS[p].hashtags, perHashtag: DEFAULTS[p].perHashtag, runHour: DEFAULTS[p].runHour }).onConflictDoNothing();
  }
  const rows = await db.select().from(t.viralSettings);
  return PLATFORMS.flatMap((p) => { const r = rows.find((x) => x.platform === p); return r ? [fromRow(r)] : []; });
}

export async function saveSettings(db: Db, platform: SocialPlatform, input: SettingsInput): Promise<void> {
  await loadSettings(db);
  await db.update(t.viralSettings).set({ ...input, updatedAt: sql`now()` }).where(eq(t.viralSettings.platform, platform));
}

/** Remember what a run did. Written for failures too, so a broken run is not retried every ten minutes. */
export async function recordRun(db: Db, platform: SocialPlatform, r: { status: string; items: number | null; added: number | null }): Promise<void> {
  await db.update(t.viralSettings).set({ lastRunAt: sql`now()`, lastStatus: r.status.slice(0, 300), lastItems: r.items, lastNew: r.added }).where(eq(t.viralSettings.platform, platform));
}
