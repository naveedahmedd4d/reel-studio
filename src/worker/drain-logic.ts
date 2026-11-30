import { JOB_TYPES, type JobType } from "../jobs/logic";

/**
 * Jobs a cloud runner (GitHub Actions, a container) may claim. Left out on purpose:
 * - write_script, voice_script: need the Claude CLI (and Whisper), which only exist on the Mac;
 * - voice_reel: reads a talk's script saved on the Mac and is keyed by feed candidate, not by reel folder;
 * - fetch_link, sync_source, download_*, viral_run: YouTube, Instagram and TikTok often block datacenter IPs;
 * - analyze: needs Whisper, so opt in with WORKER_JOB_TYPES.
 * Every type listed here must have a sync plan (src/storage/plan.ts), unless it touches no files.
 */
export const CLOUD_SAFE_JOB_TYPES: readonly JobType[] = ["noop", "ingest_clips", "align", "build", "preview"];

/** Parse a comma list such as "noop,align". Empty means no filter. An unknown name is an error, never ignored. */
export function parseJobTypes(value: string | undefined): JobType[] | undefined {
  const names = [...new Set((value ?? "").split(",").map((s) => s.trim()).filter(Boolean))];
  if (names.length === 0) return undefined;
  for (const name of names) {
    if (!(JOB_TYPES as readonly string[]).includes(name)) throw new Error(`unknown job type: ${name}`);
  }
  return names as JobType[];
}

export interface DrainOptions {
  maxJobs: number;
  /** Stop starting new jobs after this many milliseconds. */
  deadlineMs?: number;
  now?: () => number;
}

export interface DrainResult {
  ran: number;
  done: number;
  failed: number;
  stoppedBy: "empty" | "max_jobs" | "deadline";
}

/** Run jobs one after another until the queue is empty, maxJobs ran, or the deadline passed. */
export async function drainQueue(runOne: () => Promise<string | null>, opts: DrainOptions): Promise<DrainResult> {
  const now = opts.now ?? Date.now;
  const start = now();
  const result: DrainResult = { ran: 0, done: 0, failed: 0, stoppedBy: "empty" };
  while (true) {
    if (result.ran >= opts.maxJobs) return { ...result, stoppedBy: "max_jobs" };
    if (opts.deadlineMs !== undefined && now() - start >= opts.deadlineMs) return { ...result, stoppedBy: "deadline" };
    const status = await runOne();
    if (status === null) return result;
    result.ran += 1;
    if (status === "done") result.done += 1;
    if (status === "failed") result.failed += 1;
  }
}
