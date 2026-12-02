import { decryptSecret, encryptSecret, encryptionReady } from "./crypto";
import type { KeyValue } from "./gateway";

type Env = Record<string, string | undefined>;
const KEY = "apify.token";
const TOKEN_RE = /^[A-Za-z0-9_-]{20,200}$/;

export interface ApifySettings {
  hasToken: boolean;
  /** Last four characters, so you can tell which token is saved. Never the token itself. */
  tokenHint: string;
  /** Whether a token can be saved here (needs SETTINGS_ENCRYPTION_KEY). */
  canStoreKey: boolean;
  source: "none" | "saved" | "environment";
  /** For server code only. Routes must never send it to the browser. */
  token: string | null;
}

/** APIFY_TOKEN in the environment wins over a token saved in Settings. */
export async function readApifySettings(kv: KeyValue, env: Env): Promise<ApifySettings> {
  const canStoreKey = encryptionReady(env);
  const fromEnv = (env.APIFY_TOKEN ?? "").trim();
  if (fromEnv) return { hasToken: true, tokenHint: fromEnv.slice(-4), canStoreKey, source: "environment", token: fromEnv };
  const sealed = await kv.get(KEY);
  const token = sealed && canStoreKey ? decryptSecret((env.SETTINGS_ENCRYPTION_KEY ?? "").trim(), sealed) : null;
  return { hasToken: token !== null, tokenHint: token ? token.slice(-4) : "", canStoreKey, source: token ? "saved" : "none", token };
}

export async function saveApifyToken(kv: KeyValue, env: Env, raw: string): Promise<void> {
  const token = raw.trim();
  if (!TOKEN_RE.test(token)) throw new Error("That does not look like an Apify token (20 or more letters, digits, - or _ with no spaces). Copy it from Apify, Settings, API & Integrations.");
  if (!encryptionReady(env)) throw new Error("To save a token here, set SETTINGS_ENCRYPTION_KEY (at least 32 characters) in the environment of the app and the worker first.");
  await kv.set(KEY, encryptSecret((env.SETTINGS_ENCRYPTION_KEY ?? "").trim(), token));
}

export async function clearApifyToken(kv: KeyValue): Promise<void> {
  await kv.del(KEY);
}

export type ApifyTest = { ok: true; username: string; plan: string } | { ok: false; reason: string };

/** Ask Apify whose token this is. The token is only ever sent to api.apify.com. */
export async function testApifyToken(token: string, f: typeof fetch = fetch): Promise<ApifyTest> {
  try {
    const res = await f("https://api.apify.com/v2/users/me", { headers: { authorization: `Bearer ${token}` } });
    if (res.status === 401 || res.status === 403) return { ok: false, reason: "Apify rejected this token. Check that you copied the whole token and that it has not been deleted." };
    if (!res.ok) return { ok: false, reason: `Apify answered ${res.status}. Try again in a minute.` };
    const d = ((await res.json()) as { data?: { username?: string; plan?: { id?: string } } }).data;
    return { ok: true, username: d?.username ?? "(unknown)", plan: d?.plan?.id ?? "(unknown)" };
  } catch {
    return { ok: false, reason: "Could not reach Apify. Check your connection." };
  }
}
