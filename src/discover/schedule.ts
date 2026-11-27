import { and, eq, inArray, like, sql } from "drizzle-orm";
import * as t from "../db/schema";
import { enqueue, type Db } from "../jobs/queue";
import { TRENDING_PREFIX } from "./normalize";
import { capabilities } from "./providers";

/** A followed trending list is refreshed again once it is older than this. */
export const TRENDING_MAX_AGE_HOURS = 20;

export interface SourceRow { id: number; follow: boolean; lastSyncedAt: Date | null }

/** Ids of followed sources whose last sync is missing or older than `maxAgeHours`, skipping ones already queued. */
export function dueSourceIds(rows: SourceRow[], busy: ReadonlySet<number>, now: Date, maxAgeHours = TRENDING_MAX_AGE_HOURS): number[] {
  return rows
    .filter((r) => r.follow && !busy.has(r.id) && (!r.lastSyncedAt || now.getTime() - r.lastSyncedAt.getTime() > maxAgeHours * 3_600_000))
    .map((r) => r.id);
}

/**
 * Queue a sync for every followed trending source that is due. Does nothing without a YouTube API key
 * (the sync would only fail), and never queues a second sync for a source that is already waiting or running.
 * Returns the number of syncs queued.
 */
export async function enqueueDueTrending(db: Db, now = new Date()): Promise<number> {
  if (capabilities().youtube !== "api") return 0;
  const rows = await db.select({ id: t.sources.id, follow: t.sources.follow, lastSyncedAt: t.sources.lastSyncedAt })
    .from(t.sources).where(and(eq(t.sources.platform, "youtube"), like(t.sources.handle, `${TRENDING_PREFIX}%`)));
  if (!rows.length) return 0;
  const pending = await db.select({ payload: t.jobs.payload }).from(t.jobs)
    .where(and(eq(t.jobs.type, "sync_source"), inArray(t.jobs.status, ["queued", "running", "waiting_for_quota"]), sql`${t.jobs.payload}->>'sourceId' is not null`));
  const busy = new Set(pending.map((j) => Number((j.payload as { sourceId?: number }).sourceId)));
  const due = dueSourceIds(rows, busy, now);
  for (const sourceId of due) await enqueue(db, "sync_source", { sourceId });
  return due.length;
}
