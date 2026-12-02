import { appendLog, claim, complete, deferForQuota, fail, setProgress, type Db } from "../jobs/queue";
import { classifyError } from "../jobs/logic";
import { dataDir } from "../analyze/run";
import { withJobSync, type ObjectStore } from "../storage";
import { refreshLlmRuntime } from "../llm/runtime";
import { handlers } from "./handlers";

/** Claim and run one job. Returns the job's final status, or null when the queue is empty. */
export async function runOnce(db: Db, workerId: string, types?: readonly string[], store: ObjectStore | null = null): Promise<string | null> {
  const job = await claim(db, workerId, types);
  if (!job) return null;
  const handler = handlers[job.type];
  try {
    if (!handler) throw new Error(`no handler for job type '${job.type}' yet`);
    await refreshLlmRuntime(db); // the Gateway settings may have changed on the Settings page since the last job
    const ctx = { job, log: (line: string) => appendLog(db, job.id, line), progress: (f: number) => setProgress(db, job.id, f) };
    // With a store (cloud worker) the job's files are pulled first and the results pushed after; without one, nothing changes.
    await withJobSync(store, dataDir(), job.type, job.payload, () => handler(ctx, db), ctx.log);
    await complete(db, job.id);
    return "done";
  } catch (e) {
    const c = classifyError(e);
    await appendLog(db, job.id, `error: ${c.message}`);
    if (c.kind === "quota") {
      await deferForQuota(db, job.id, c.retryAt, c.message);
      return "waiting_for_quota";
    }
    return fail(db, job.id, job.attempts, c.message);
  }
}
