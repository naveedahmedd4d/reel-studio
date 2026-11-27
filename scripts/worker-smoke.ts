/** End-to-end check of the job queue against the real database. Creates and removes its own jobs. */
import assert from "node:assert/strict";
import { inArray, eq } from "drizzle-orm";
import { connect } from "../src/db/client";
import { jobs } from "../src/db/schema";
import { claim, complete, enqueue, heartbeat, requeueStale } from "../src/jobs/queue";
import { runOnce } from "../src/worker/run";

async function main() {
  const { db, pool } = connect();
  const created: number[] = [];
  const row = async (id: number) => (await db.select().from(jobs).where(eq(jobs.id, id)))[0]!;
  try {
    const pending = await db.select({ id: jobs.id }).from(jobs).where(inArray(jobs.status, ["queued", "running", "waiting_for_quota"]));
    assert.equal(pending.length, 0, "queue must be empty before the smoke test");

    const ok = await enqueue(db, "noop", { message: "smoke" }); created.push(ok);
    assert.equal(await runOnce(db, "smoke"), "done");
    const r1 = await row(ok);
    assert.equal(r1.status, "done"); assert.equal(r1.progress, 1);
    assert.match(r1.logTail, /noop finished/);
    console.log("ok: job runs, logs and completes");

    const bad = await enqueue(db, "noop", { failWith: "boom" }); created.push(bad);
    assert.equal(await runOnce(db, "smoke"), "queued");
    const r2 = await row(bad);
    assert.equal(r2.error, "boom"); assert.equal(r2.attempts, 1); assert.ok(r2.retryAt && r2.retryAt > new Date());
    console.log("ok: failure retries later with backoff");
    assert.equal(await runOnce(db, "smoke"), null, "a job waiting on backoff must not be claimed");
    console.log("ok: backoff is respected");

    const q = await enqueue(db, "noop", { quotaRetryInSec: 3600 }); created.push(q);
    assert.equal(await runOnce(db, "smoke"), "waiting_for_quota");
    const r3 = await row(q);
    assert.equal(r3.status, "waiting_for_quota"); assert.equal(r3.attempts, 0);
    console.log("ok: quota limit waits and is not counted as a failure");

    await assert.rejects(() => enqueue(db, "rm -rf", {}), /unknown job type/);
    await assert.rejects(() => enqueue(db, "align", { reelSlug: "../etc" }));
    console.log("ok: only allowlisted job types with valid payloads are accepted");

    await db.delete(jobs).where(inArray(jobs.id, created)); created.length = 0;

    const a = await enqueue(db, "noop", {}); const b = await enqueue(db, "noop", {}); created.push(a, b);
    const [c1, c2] = await Promise.all([claim(db, "w1"), claim(db, "w2")]);
    assert.ok(c1 && c2 && c1.id !== c2.id, "two workers must get different jobs");
    console.log("ok: concurrent workers never claim the same job");
    await complete(db, c1.id); await complete(db, c2.id);

    const s = await enqueue(db, "noop", {}); created.push(s);
    await claim(db, "dead-worker");
    await db.update(jobs).set({ updatedAt: new Date(Date.now() - 3600_000) }).where(eq(jobs.id, s));
    assert.ok((await requeueStale(db, 600)) >= 1);
    assert.equal((await row(s)).status, "queued");
    console.log("ok: a job left running by a dead worker is requeued");

    await heartbeat(db, "smoke-worker", "test");
    console.log("ok: heartbeat written");
    console.log("ALL PASS");
  } finally {
    if (created.length) await db.delete(jobs).where(inArray(jobs.id, created));
    await pool.end();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
