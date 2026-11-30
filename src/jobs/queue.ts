import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "../db/schema";
import { backoffSeconds, parseJob, type JobType } from "./logic";

export type Db = NodePgDatabase<typeof schema>;
export const LOG_MAX = 8000;
export const MAX_ATTEMPTS = 3;

export interface ClaimedJob {
  id: number;
  type: JobType;
  reelId: number | null;
  payload: unknown;
  attempts: number;
}

export async function enqueue(db: Db, type: string, payload: unknown, reelId?: number): Promise<number> {
  const job = parseJob(type, payload);
  const [row] = await db
    .insert(schema.jobs)
    .values({ type: job.type, payload: job.payload as object, reelId: reelId ?? null })
    .returning({ id: schema.jobs.id });
  return row!.id;
}

/** Atomically take the oldest runnable job. Two workers never get the same row (SKIP LOCKED). */
/** Claim the next job. `types` limits which job types this worker may take (all types when omitted or empty). */
export async function claim(db: Db, workerId: string, types?: readonly string[]): Promise<ClaimedJob | null> {
  const typeFilter = types?.length ? sql`and type in (${sql.join(types.map((t) => sql`${t}`), sql`, `)})` : sql``;
  const res = await db.execute(sql`
    update jobs set status = 'running', locked_by = ${workerId}, attempts = attempts + 1, updated_at = now()
    where id = (
      select id from jobs
      where status in ('queued', 'waiting_for_quota') and (retry_at is null or retry_at <= now()) ${typeFilter}
      order by id for update skip locked limit 1
    )
    returning id, type, reel_id as "reelId", payload, attempts`);
  return (res.rows[0] as ClaimedJob | undefined) ?? null;
}

export async function appendLog(db: Db, id: number, line: string): Promise<void> {
  await db.execute(sql`
    update jobs set log_tail = right(log_tail || ${line + "\n"}, ${LOG_MAX}), updated_at = now() where id = ${id}`);
}

export async function setProgress(db: Db, id: number, progress: number): Promise<void> {
  await db.execute(sql`update jobs set progress = ${progress}, updated_at = now() where id = ${id}`);
}

export async function complete(db: Db, id: number): Promise<void> {
  await db.execute(sql`
    update jobs set status = 'done', progress = 1, locked_by = null, error = null, updated_at = now() where id = ${id}`);
}

/** Retry with backoff until MAX_ATTEMPTS, then mark failed. */
export async function fail(db: Db, id: number, attempts: number, message: string): Promise<"queued" | "failed"> {
  if (attempts < MAX_ATTEMPTS) {
    const wait = backoffSeconds(attempts);
    await db.execute(sql`
      update jobs set status = 'queued', locked_by = null, error = ${message},
        retry_at = now() + make_interval(secs => ${wait}), updated_at = now() where id = ${id}`);
    return "queued";
  }
  await db.execute(sql`
    update jobs set status = 'failed', locked_by = null, error = ${message}, updated_at = now() where id = ${id}`);
  return "failed";
}

/** Quota limit: wait for the retry time. This does not count as a failure. */
export async function deferForQuota(db: Db, id: number, retryAt: Date, message: string): Promise<void> {
  await db.execute(sql`
    update jobs set status = 'waiting_for_quota', locked_by = null, error = ${message},
      retry_at = ${retryAt.toISOString()}, attempts = greatest(attempts - 1, 0), updated_at = now() where id = ${id}`);
}

/** A worker that died mid-job leaves it `running`. Put such jobs back in the queue. */
export async function requeueStale(db: Db, olderThanSec: number): Promise<number> {
  const res = await db.execute(sql`
    update jobs set status = 'queued', locked_by = null, updated_at = now()
    where status = 'running' and updated_at < now() - make_interval(secs => ${olderThanSec})`);
  return res.rowCount ?? 0;
}

export async function heartbeat(db: Db, workerId: string, version: string): Promise<void> {
  await db.execute(sql`
    insert into worker (id, last_heartbeat, version) values (${workerId}, now(), ${version})
    on conflict (id) do update set last_heartbeat = now(), version = excluded.version`);
}
