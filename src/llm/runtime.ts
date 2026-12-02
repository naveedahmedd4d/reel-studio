import type { Db } from "../jobs/queue";
import { dbKeyValue } from "../settings/kv";
import { readGatewaySettings } from "../settings/gateway";
import type { GatewayConfig } from "./gateway-client";

/**
 * Settings the app saves in its database (Settings page) that the LLM code needs at call time. A process loads them with
 * refreshLlmRuntime before running a job. Kept on globalThis so every bundle of the web app sees the same copy.
 */
export interface LlmRuntime {
  gateway: GatewayConfig | null;
  /** Try the gateway first for the writing steps. */
  gatewayFirst: boolean;
}

const g = globalThis as unknown as { __llmRuntime?: LlmRuntime };
const EMPTY: LlmRuntime = { gateway: null, gatewayFirst: false };

export const getLlmRuntime = (): LlmRuntime => g.__llmRuntime ?? EMPTY;
export const setLlmRuntime = (r: LlmRuntime): void => { g.__llmRuntime = r; };

/** Read the saved settings. A database hiccup keeps the last known values rather than stopping the job. */
export async function refreshLlmRuntime(db: Db, env: Record<string, string | undefined> = process.env): Promise<LlmRuntime> {
  try {
    const s = await readGatewaySettings(dbKeyValue(db), env);
    const gateway = s.url && s.key ? { url: s.url, key: s.key } : null;
    setLlmRuntime({ gateway, gatewayFirst: s.enabled && gateway !== null });
  } catch (e) {
    console.error("could not read the saved LLM settings, keeping the last ones:", e instanceof Error ? e.message : e);
  }
  return getLlmRuntime();
}
