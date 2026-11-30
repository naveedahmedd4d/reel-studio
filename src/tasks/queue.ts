import { and, asc, eq, inArray, sql } from "drizzle-orm";
import * as t from "../db/schema";
import type { Db } from "../jobs/queue";
import { HttpError } from "../lib/security";
import type { TaskPlan } from "./plan";
import { ACTIVE, afterFailure, canTransition, isBlocked, type TaskStatus } from "./state";

/** A task sitting in an active stage this long (seconds) means the extension went away. */
export const STALE_AFTER_SEC = 600;

export type TaskRow = typeof t.generationTasks.$inferSelect;

/** Apply a plan from `planTasks`: insert the new tasks and put the failed ones back in the queue. */
export async function createTasks(db: Db, reelId: number, plan: TaskPlan): Promise<{ created: number; requeued: number }> {
  if (plan.create.length) {
    await db.insert(t.generationTasks).values(plan.create.map((d) => ({ reelId, slot: d.slot, prompt: d.prompt, referenceKeys: d.referenceKeys, settings: d.settings })));
  }
  let requeued = 0;
  if (plan.requeueSlots.length) {
    const rows = await db.update(t.generationTasks)
      .set({ status: "queued", attempts: 0, blockedReason: null, screenshotKey: null, clipKey: null, updatedAt: sql`now()` })
      .where(and(eq(t.generationTasks.reelId, reelId), inArray(t.generationTasks.slot, plan.requeueSlots), inArray(t.generationTasks.status, ["failed", "done"])))
      .returning({ id: t.generationTasks.id });
    requeued = rows.length;
  }
  return { created: plan.create.length, requeued };
}

/** Put tasks the extension stopped working on back in the queue. Returns how many. */
export async function requeueStaleTasks(db: Db, olderThanSec = STALE_AFTER_SEC): Promise<number> {
  const rows = await db.update(t.generationTasks)
    .set({ status: "queued", updatedAt: sql`now()` })
    .where(and(inArray(t.generationTasks.status, [...ACTIVE]), sql`${t.generationTasks.updatedAt} < now() - make_interval(secs => ${olderThanSec})`))
    .returning({ id: t.generationTasks.id });
  return rows.length;
}

/**
 * Hand the extension its next task: the oldest queued one, marked `opening`. Two extensions never get the same row
 * (SKIP LOCKED). Stale tasks are put back first, so no background process is needed to notice a crashed extension.
 */
export async function claimTask(db: Db): Promise<TaskRow | null> {
  await requeueStaleTasks(db);
  const res = await db.execute(sql`
    update generation_tasks set status = 'opening', attempts = attempts + 1, blocked_reason = null, updated_at = now()
    where id = (select id from generation_tasks where status = 'queued' order by id for update skip locked limit 1)
    returning id`);
  const id = (res.rows[0] as { id: number } | undefined)?.id;
  if (!id) return null;
  const [row] = await db.select().from(t.generationTasks).where(eq(t.generationTasks.id, id));
  return row ?? null;
}

/** Move a task to a new status, refusing changes the state rules do not allow. `reason` explains a blocked stop. */
export async function updateTaskStatus(db: Db, id: number, to: TaskStatus, extra: { reason?: string; screenshotKey?: string } = {}): Promise<TaskRow> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(t.generationTasks).where(eq(t.generationTasks.id, id)).for("update");
    if (!row) throw new HttpError(404, "task not found");
    if (!canTransition(row.status as TaskStatus, to)) throw new HttpError(409, `a task cannot go from ${row.status} to ${to}`);
    const [updated] = await tx.update(t.generationTasks).set({
      status: to,
      blockedReason: isBlocked(to) ? (extra.reason ?? null) : null,
      screenshotKey: isBlocked(to) ? (extra.screenshotKey ?? row.screenshotKey) : null,
      updatedAt: sql`now()`,
    }).where(eq(t.generationTasks.id, id)).returning();
    return updated!;
  });
}

/** The clip was fetched and saved: mark the task done and remember the file. Only a task that was downloading can finish. */
export async function completeTask(db: Db, id: number, clipKey: string): Promise<TaskRow> {
  const done = await updateTaskStatus(db, id, "done");
  const [row] = await db.update(t.generationTasks).set({ clipKey }).where(eq(t.generationTasks.id, id)).returning();
  return row ?? done;
}

/** Record a failure: back to the queue for another try, or failed once the attempts are used. */
export async function failTask(db: Db, id: number, message: string): Promise<{ status: "queued" | "failed" }> {
  const [row] = await db.select({ attempts: t.generationTasks.attempts }).from(t.generationTasks).where(eq(t.generationTasks.id, id));
  if (!row) throw new HttpError(404, "task not found");
  const status = afterFailure(row.attempts);
  await db.update(t.generationTasks).set({ status, blockedReason: message.slice(0, 300), updatedAt: sql`now()` }).where(eq(t.generationTasks.id, id));
  return { status };
}

/** You fixed what blocked it (signed in, solved the check, added credits): put it back in the queue. */
export async function resumeTask(db: Db, id: number): Promise<TaskRow> {
  const [row] = await db.select({ status: t.generationTasks.status }).from(t.generationTasks).where(eq(t.generationTasks.id, id));
  if (!row) throw new HttpError(404, "task not found");
  if (!isBlocked(row.status)) throw new HttpError(409, "this task is not waiting for you");
  return updateTaskStatus(db, id, "queued");
}

export async function listTasks(db: Db, reelId: number): Promise<TaskRow[]> {
  return db.select().from(t.generationTasks).where(eq(t.generationTasks.reelId, reelId)).orderBy(asc(t.generationTasks.id));
}
