import { hostname } from "node:os";
import { connect } from "../db/client";
import { enqueueDueTrending } from "../discover/schedule";
import { enqueueDueViral } from "../viral/run";
import { heartbeat, requeueStale } from "../jobs/queue";
import { refreshLlmRuntime } from "../llm/runtime";
import { runOnce } from "./run";

const VERSION = "0.1.0";
const POLL_MS = 2000;
const TRENDING_CHECK_MS = 10 * 60_000;
const HEARTBEAT_MS = 5000;
const STALE_AFTER_SEC = 600;

async function main() {
  const { db, pool } = connect();
  const workerId = `${hostname()}-${process.pid}`;
  let stopping = false;
  for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => (stopping = true));

  console.log(`worker ${workerId} started`);
  const requeued = await requeueStale(db, STALE_AFTER_SEC);
  if (requeued) console.log(`requeued ${requeued} stale job(s)`);

  const beat = setInterval(() => heartbeat(db, workerId, VERSION).catch((e) => console.error("heartbeat failed", e)), HEARTBEAT_MS);
  await heartbeat(db, workerId, VERSION);

  let nextTrendingCheck = 0;
  while (!stopping) {
    if (Date.now() >= nextTrendingCheck) {
      nextTrendingCheck = Date.now() + TRENDING_CHECK_MS;
      await refreshLlmRuntime(db); // a token saved in Settings (Apify) is needed to decide what is due
      try {
        const queued = await enqueueDueTrending(db);
        if (queued) console.log(`queued ${queued} trending refresh(es)`);
      } catch (e) {
        console.error("trending check failed", e instanceof Error ? e.message : e);
      }
      try {
        const viral = await enqueueDueViral(db);
        if (viral) console.log(`queued ${viral} daily viral run(s)`);
      } catch (e) {
        console.error("daily viral check failed", e instanceof Error ? e.message : e);
      }
    }
    try {
      const status = await runOnce(db, workerId);
      if (status) console.log(`job finished: ${status}`);
      else await new Promise((r) => setTimeout(r, POLL_MS));
    } catch (e) {
      console.error("worker loop error", e); // e.g. the database is unreachable
      await new Promise((r) => setTimeout(r, POLL_MS * 2));
    }
  }
  clearInterval(beat);
  await pool.end();
  console.log("worker stopped");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
