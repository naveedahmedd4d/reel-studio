import { desc } from "drizzle-orm";
import * as t from "../db/schema";
import type { Db } from "../jobs/queue";
import { appendLog } from "../jobs/queue";
import { HttpError } from "../lib/security";
import { readGatewaySettings } from "../settings/gateway";
import { dbKeyValue } from "../settings/kv";
import { triggerCloudWorker } from "./cloud";
import { decideRoute, readWorkerMode, type RouteDecision, type RouteState } from "./mode";

type Env = Record<string, string | undefined>;
const ONLINE_WITHIN_MS = 15_000;

/** True when the Mac worker has reported in during the last 15 seconds (the cloud runner never does). */
export async function macWorkerOnline(db: Db, now = Date.now()): Promise<boolean> {
  const [w] = await db.select({ at: t.worker.lastHeartbeat }).from(t.worker).orderBy(desc(t.worker.lastHeartbeat)).limit(1);
  return !!w && now - w.at.getTime() < ONLINE_WITHIN_MS;
}

export async function routeState(db: Db, env: Env = process.env): Promise<RouteState> {
  const kv = dbKeyValue(db);
  const { mode, cloudReady } = await readWorkerMode(kv, env);
  const g = await readGatewaySettings(kv, env);
  return { mode, cloudReady, macOnline: cloudReady ? await macWorkerOnline(db) : false, gatewayReady: g.enabled && g.hasKey && g.url !== "" };
}

/** Before queueing a job: decide where it will run. Throws (with the reason) when the chosen mode cannot run it. */
export async function routeJob(db: Db, type: string, env: Env = process.env): Promise<RouteDecision> {
  const route = decideRoute(type, await routeState(db, env));
  if (!route.allow) throw new HttpError(400, route.block ?? "this step cannot run with the current worker setting");
  return route;
}

/** After queueing a job: start the cloud run if the decision says so, and record what happened in the job's log. */
export async function finishRouting(db: Db, jobId: number, type: string, route: RouteDecision, env: Env = process.env): Promise<void> {
  if (route.dispatch) {
    const started = await triggerCloudWorker(env, type);
    await appendLog(db, jobId, started.ok ? "cloud worker started (GitHub Actions); it can take a minute to begin" : `could not start the cloud worker: ${started.reason}`);
  } else if (route.note) {
    await appendLog(db, jobId, route.note);
  }
}
