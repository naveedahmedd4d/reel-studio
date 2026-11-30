import { appendLog, claim, complete, deferForQuota, fail, setProgress, type Db } from "../jobs/queue";
import { classifyError } from "../jobs/logic";
import { handlers } from "./handlers";

/** Claim and run one job. Returns the job's final status, or null when the queue is empty. */
export async function runOnce(db: Db, workerId: string, types?: readonly string[]): Promise<string | null> {
  const job = await claim(db, workerId, types);
  if (!job) return null;
  const handler = handlers[job.type];
  try {
    if (!handler) throw new Error(`no handler for job type '${job.type}' yet`);
    await handler(
      { job, log: (line) => appendLog(db, job.id, line), progress: (f) => setProgress(db, job.id, f) },
      db,
    );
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
