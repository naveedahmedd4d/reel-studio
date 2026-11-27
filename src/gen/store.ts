import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import * as t from "../db/schema";

export const BLOCKED = ["needs_login", "needs_captcha", "needs_human", "out_of_credits"] as const;
export const ACTIVE = ["queued", "opening", "uploading_refs", "submitting", "generating", "downloading"] as const;

/** A task as the app and the extension see it. */
export async function listTasks(filter: { reelId?: number; statuses?: readonly string[] }) {
  const { db } = getDb();
  const conds = [filter.reelId ? eq(t.generationTasks.reelId, filter.reelId) : undefined, filter.statuses ? inArray(t.generationTasks.status, [...filter.statuses]) : undefined].filter(Boolean);
  const rows = await db.select({ task: t.generationTasks, slug: t.reels.slug, title: t.reels.title })
    .from(t.generationTasks).innerJoin(t.reels, eq(t.reels.id, t.generationTasks.reelId))
    .where(conds.length ? and(...(conds as never[])) : undefined).orderBy(t.generationTasks.id);
  return rows.map(({ task, slug, title }) => ({
    id: task.id, reelSlug: slug, reelTitle: title, slot: task.slot, prompt: task.prompt, status: task.status,
    blockedReason: task.blockedReason, screenshotKey: task.screenshotKey, attempts: task.attempts, referenceKeys: task.referenceKeys as string[],
    settings: task.settings, clipKey: task.clipKey, updatedAt: task.updatedAt,
  }));
}

/** Tasks the extension started today. Used for the daily cap. */
export async function startedToday(): Promise<number> {
  const { db } = getDb();
  const res = await db.execute(sql`select count(*)::int as n from generation_tasks where attempts > 0 and updated_at >= date_trunc('day', now())`);
  return (res.rows[0] as { n: number }).n;
}
