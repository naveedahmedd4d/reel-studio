/**
 * One-shot worker for cloud runners: claim jobs until the queue is empty (or a limit is hit), then exit.
 *
 *   npm run worker:once -- [--max-jobs 5] [--max-minutes 30]
 *
 * WORKER_JOB_TYPES (comma list) limits what this worker may claim; it defaults to CLOUD_SAFE_JOB_TYPES.
 * Exit code is 1 when any job failed for good, so a CI run shows red.
 */
import { existsSync } from "node:fs";
import { hostname } from "node:os";
import path from "node:path";
import { connect } from "../db/client";
import { requeueStale } from "../jobs/queue";
import { storeFromEnv } from "../storage";
import { CLOUD_SAFE_JOB_TYPES, drainQueue, parseJobTypes } from "./drain-logic";
import { backendsFor } from "../llm";
import { refreshLlmRuntime } from "../llm/runtime";
import { LLM_JOB_TYPES, claimableTypes } from "./cloud";
import { runOnce } from "./run";

const STALE_AFTER_SEC = 600;

function numberArg(name: string, fallback: number): number {
  const i = process.argv.indexOf(name);
  if (i === -1) return fallback;
  const n = Number(process.argv[i + 1]);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} needs a positive number`);
  return n;
}

async function main() {
  const explicit = parseJobTypes(process.env.WORKER_JOB_TYPES);
  const maxJobs = numberArg("--max-jobs", 5);
  const maxMinutes = numberArg("--max-minutes", 30);
  const { db, pool } = connect();
  const workerId = `${hostname()}-cloud-${process.pid}`;
  try {
    await refreshLlmRuntime(db); // the gateway saved in Settings, if any
    // Without WORKER_JOB_TYPES: take every cloud job this runner can really do (a model for writing, Whisper for analyze).
    const llmReady = LLM_JOB_TYPES.every((t) => backendsFor(t).some((b) => b.available()));
    const whisperReady = existsSync(process.env.WHISPER_PY ?? path.join(process.cwd(), "pipeline", ".venv-asr", "bin", "python"));
    const types = explicit ?? claimableTypes(CLOUD_SAFE_JOB_TYPES, { llmReady, whisperReady });
    if (!explicit) {
      const skipped = CLOUD_SAFE_JOB_TYPES.filter((t) => !types.includes(t));
      if (skipped.length) console.log(`not taking: ${skipped.join(", ")} (${!llmReady ? "no language model on this runner" : ""}${!llmReady && !whisperReady ? "; " : ""}${!whisperReady ? "Whisper is not installed" : ""})`);
    }
    console.log(`cloud worker ${workerId} claiming: ${types.join(", ")} (max ${maxJobs} jobs, ${maxMinutes} min)`);
    await requeueStale(db, STALE_AFTER_SEC);
    const store = storeFromEnv(process.env);
    console.log(`file storage: ${store ? process.env.STORAGE_DRIVER : "local disk (DATA_DIR)"}`);
    const result = await drainQueue(() => runOnce(db, workerId, types, store), { maxJobs, deadlineMs: maxMinutes * 60_000 });
    console.log(`drained: ${JSON.stringify(result)}`);
    if (result.failed > 0) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
