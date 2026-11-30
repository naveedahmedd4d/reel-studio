import type { JobType } from "../jobs/logic";
import { syncPlan } from "./plan";
import { pullPrefix, pushPrefix } from "./sync";
import type { ObjectStore } from "./types";

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Run a job with its files in place. With a store: pull what the job needs, run it, then push the reel folder.
 * Without one (the Mac default) or for jobs that touch no reel folder: just run it.
 * Nothing is pushed when the job throws, so a half-finished job cannot overwrite good files in the store.
 */
export async function withJobSync<T>(
  store: ObjectStore | null,
  localRoot: string,
  type: JobType,
  payload: unknown,
  run: () => Promise<T>,
  log: (line: string) => Promise<void> = async () => {},
): Promise<T> {
  const plan = store ? syncPlan(type, payload) : null;
  if (!store || !plan) return run();

  let pulled = 0;
  let pulledBytes = 0;
  for (const prefix of plan.pull) {
    const r = await pullPrefix(store, localRoot, prefix);
    pulled += r.transferred;
    pulledBytes += r.bytes;
  }
  await log(`storage: pulled ${plural(pulled, "file")} (${(pulledBytes / 1e6).toFixed(1)} MB)`);

  const result = await run();

  let pushed = 0;
  let pushedBytes = 0;
  for (const prefix of plan.push) {
    const r = await pushPrefix(store, localRoot, prefix);
    pushed += r.transferred;
    pushedBytes += r.bytes;
  }
  await log(`storage: pushed ${plural(pushed, "file")} (${(pushedBytes / 1e6).toFixed(1)} MB)`);
  return result;
}
