import type { KeyValue } from "../settings/gateway";
import { CLOUD_JOB_TYPES, LLM_JOB_TYPES, cloudBlocker, cloudMode } from "./cloud";

/**
 * Where jobs run.
 *   auto  : your Mac worker takes jobs while it is running; otherwise the cloud takes what it can. Mac-only steps wait for the Mac.
 *   cloud : only the cloud (GitHub Actions). Steps that need the Mac are refused with a reason.
 *   local : only your Mac worker. The cloud is never started.
 */
export type WorkerMode = "auto" | "cloud" | "local";
export const WORKER_MODES: readonly WorkerMode[] = ["auto", "cloud", "local"];
const KEY = "worker.mode";

type Env = Record<string, string | undefined>;

/** The mode that applies now. Without a cloud setup (CLOUD_WORKER_REPO and CLOUD_WORKER_TOKEN) the Mac is the only possible mode. */
export async function readWorkerMode(kv: KeyValue, env: Env): Promise<{ mode: WorkerMode; cloudReady: boolean }> {
  const cloudReady = cloudMode(env);
  if (!cloudReady) return { mode: "local", cloudReady };
  const saved = await kv.get(KEY);
  return { mode: (WORKER_MODES as readonly string[]).includes(saved ?? "") ? (saved as WorkerMode) : "auto", cloudReady };
}

export async function saveWorkerMode(kv: KeyValue, mode: WorkerMode): Promise<void> {
  if (!WORKER_MODES.includes(mode)) throw new Error("mode must be auto, cloud or local");
  await kv.set(KEY, mode);
}

export interface RouteState {
  mode: WorkerMode;
  cloudReady: boolean;
  /** The Mac worker has reported in within the last few seconds. */
  macOnline: boolean;
  /** The Claude gateway is saved and switched on (the cloud runner has no other way to write). */
  gatewayReady: boolean;
}

export interface RouteDecision {
  allow: boolean;
  /** Why the job is refused (only when allow is false). */
  block?: string;
  /** Start a GitHub Actions run for this job. */
  dispatch: boolean;
  /** Something the person should know, written to the job's log. */
  note?: string;
}

const isCloudType = (t: string): boolean => (CLOUD_JOB_TYPES as readonly string[]).includes(t);
const isWriting = (t: string): boolean => (LLM_JOB_TYPES as readonly string[]).includes(t);
const MAC_WAIT_NOTE = "This step needs your Mac. It runs as soon as the Mac worker is running (npm run worker in the reel-studio folder).";

/** What to do with a job that is about to be queued. Pure: the routes read the state and apply the answer. */
export function decideRoute(type: string, s: RouteState): RouteDecision {
  if (!s.cloudReady || s.mode === "local") return { allow: true, dispatch: false };

  if (s.mode === "cloud") {
    const block = cloudBlocker(type, { cloud: true, gatewayReady: s.gatewayReady });
    return block ? { allow: false, block, dispatch: false } : { allow: true, dispatch: isCloudType(type) };
  }

  // auto
  if (!isCloudType(type)) return { allow: true, dispatch: false, ...(s.macOnline ? {} : { note: MAC_WAIT_NOTE }) };
  if (s.macOnline) return { allow: true, dispatch: false };
  if (isWriting(type) && !s.gatewayReady) {
    return { allow: true, dispatch: false, note: "The cloud cannot write without the Claude gateway (Settings), so this waits for your Mac worker. Turn the gateway on to let the cloud do it." };
  }
  return { allow: true, dispatch: true };
}
