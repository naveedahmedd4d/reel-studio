import type { Db } from "../jobs/queue";
import { dbKeyValue } from "../settings/kv";
import { readGatewaySettings } from "../settings/gateway";
import { readApifySettings } from "../settings/apify";
import type { GatewayConfig } from "./gateway-client";

/**
 * Settings the app saves in its database (Settings page) that the LLM code needs at call time. A process loads them with
 * refreshLlmRuntime before running a job. Kept on globalThis so every bundle of the web app sees the same copy.
 */
export interface LlmRuntime {
  gateway: GatewayConfig | null;
  /** Try the gateway first for the writing steps. */
  gatewayFirst: boolean;
  /** The Apify token saved in Settings (APIFY_TOKEN in the environment wins; see getApifyToken). */
  apifyToken?: string | null;
}

const g = globalThis as unknown as { __llmRuntime?: LlmRuntime };
const EMPTY: LlmRuntime = { gateway: null, gatewayFirst: false };

export const getLlmRuntime = (): LlmRuntime => g.__llmRuntime ?? EMPTY;
export const setLlmRuntime = (r: LlmRuntime): void => { g.__llmRuntime = r; };

/** Read the saved settings. A database hiccup keeps the last known values rather than stopping the job. */
export async function refreshLlmRuntime(db: Db, env: Record<string, string | undefined> = process.env): Promise<LlmRuntime> {
  try {
    const kv = dbKeyValue(db);
    const s = await readGatewaySettings(kv, env);
    const gateway = s.url && s.key ? { url: s.url, key: s.key } : null;
    const apify = await readApifySettings(kv, env);
    setLlmRuntime({ gateway, gatewayFirst: s.enabled && gateway !== null, apifyToken: apify.token });
  } catch (e) {
    console.error("could not read the saved LLM settings, keeping the last ones:", e instanceof Error ? e.message : e);
  }
  return getLlmRuntime();
}

/** The Apify token to use: APIFY_TOKEN in the environment, else the one saved in Settings (loaded by refreshLlmRuntime). Empty when there is none. */
export function getApifyToken(env: Record<string, string | undefined> = process.env): string {
  return (env.APIFY_TOKEN ?? "").trim() || getLlmRuntime().apifyToken || "";
}
