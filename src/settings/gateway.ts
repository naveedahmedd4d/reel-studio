import { checkGatewayUrl } from "../llm/gateway-client";
import { decryptSecret, encryptSecret, encryptionReady } from "./crypto";

/** Where settings are kept (the app_settings table in the app; a Map in tests). */
export interface KeyValue {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
}

type Env = Record<string, string | undefined>;
const K = { url: "gateway.url", key: "gateway.key", enabled: "gateway.enabled" } as const;

export interface GatewaySettings {
  url: string;
  hasKey: boolean;
  /** Last four characters of the key, so you can tell which one is saved. Never the key itself. */
  keyHint: string;
  /** Use the gateway first for the writing steps. */
  enabled: boolean;
  /** Whether a key can be saved here (needs SETTINGS_ENCRYPTION_KEY). */
  canStoreKey: boolean;
  source: "none" | "saved" | "environment";
  /** The key, for server code only. Routes must never send it to the browser. */
  key: string | null;
}

/** GATEWAY_URL and GATEWAY_KEY in the environment win over what is saved here. */
export async function readGatewaySettings(kv: KeyValue, env: Env): Promise<GatewaySettings> {
  const canStoreKey = encryptionReady(env);
  const enabled = (await kv.get(K.enabled)) === "1";
  const envUrl = (env.GATEWAY_URL ?? "").trim();
  const envKey = (env.GATEWAY_KEY ?? "").trim();
  if (envUrl && envKey) return { url: envUrl, hasKey: true, keyHint: envKey.slice(-4), enabled, canStoreKey, source: "environment", key: envKey };

  const url = (await kv.get(K.url)) ?? "";
  const sealed = await kv.get(K.key);
  const key = sealed && canStoreKey ? decryptSecret((env.SETTINGS_ENCRYPTION_KEY ?? "").trim(), sealed) : null;
  return { url, hasKey: key !== null, keyHint: key ? key.slice(-4) : "", enabled, canStoreKey, source: url || key ? "saved" : "none", key };
}

/** Save the address and switch. A blank key keeps the saved one. */
export async function saveGatewaySettings(kv: KeyValue, env: Env, input: { url: string; key: string; enabled: boolean }): Promise<void> {
  const url = input.url.trim();
  let cleanUrl = "";
  if (url) {
    const c = checkGatewayUrl(url);
    if (!c.ok) throw new Error(`The address is not accepted: ${c.reason}.`);
    cleanUrl = c.url;
  }
  const key = input.key.trim();
  if (key) {
    if (!key.startsWith("ck_live_")) throw new Error("A gateway key starts with ck_live_. Copy it from the gateway's API keys page.");
    if (!encryptionReady(env)) throw new Error("To save a key here, set SETTINGS_ENCRYPTION_KEY (at least 32 characters) in the environment of the app and the worker first.");
    await kv.set(K.key, encryptSecret((env.SETTINGS_ENCRYPTION_KEY ?? "").trim(), key));
  }
  if (cleanUrl) await kv.set(K.url, cleanUrl);
  else await kv.del(K.url);
  await kv.set(K.enabled, input.enabled ? "1" : "0");
}

export async function clearGatewayKey(kv: KeyValue): Promise<void> {
  await kv.del(K.key);
}
