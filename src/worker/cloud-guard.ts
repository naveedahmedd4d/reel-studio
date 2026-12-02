import { HttpError } from "../lib/security";
import type { Db } from "../jobs/queue";
import { appendLog } from "../jobs/queue";
import { readGatewaySettings } from "../settings/gateway";
import { dbKeyValue } from "../settings/kv";
import { CLOUD_JOB_TYPES, cloudBlocker, cloudMode, triggerCloudWorker } from "./cloud";

/** Before queueing a job: in cloud mode, refuse (with the reason) a job no cloud runner can do, instead of leaving it queued forever. */
export async function cloudGuard(db: Db, type: string, env: Record<string, string | undefined> = process.env): Promise<void> {
  const cloud = cloudMode(env);
  if (!cloud) return;
  const g = await readGatewaySettings(dbKeyValue(db), env);
  const blocked = cloudBlocker(type, { cloud, gatewayReady: g.enabled && g.hasKey && g.url !== "" });
  if (blocked) throw new HttpError(400, blocked);
}

/** After queueing a job: in cloud mode start a GitHub Actions run. The outcome is written to the job's log. */
export async function startCloudWorker(db: Db, jobId: number, type: string, env: Record<string, string | undefined> = process.env): Promise<void> {
  if (!cloudMode(env) || !(CLOUD_JOB_TYPES as readonly string[]).includes(type)) return;
  const started = await triggerCloudWorker(env, type);
  await appendLog(db, jobId, started.ok ? "cloud worker started (GitHub Actions); it can take a minute to begin" : `could not start the cloud worker: ${started.reason}`);
}
