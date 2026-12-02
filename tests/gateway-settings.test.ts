import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, encryptionReady } from "../src/settings/crypto";
import { checkGatewayUrl } from "../src/llm/gateway-client";
import { clearGatewayKey, readGatewaySettings, saveGatewaySettings, type KeyValue } from "../src/settings/gateway";

const SECRET = "x".repeat(40);
const memKv = (): KeyValue & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, get: async (k) => data.get(k) ?? null, set: async (k, v) => { data.set(k, v); }, del: async (k) => { data.delete(k); } };
};
const URL_OK = "https://claude-llm.vercel.app/api/v1/run/11111111-2222-3333-4444-555555555555";

describe("encryption", () => {
  it("round-trips and never stores the plain text", () => {
    const sealed = encryptSecret(SECRET, "ck_live_abc123");
    expect(sealed).not.toContain("ck_live_abc123");
    expect(decryptSecret(SECRET, sealed)).toBe("ck_live_abc123");
  });
  it("gives a different sealed value each time and refuses a wrong secret or damaged data", () => {
    expect(encryptSecret(SECRET, "a")).not.toBe(encryptSecret(SECRET, "a"));
    expect(decryptSecret("y".repeat(40), encryptSecret(SECRET, "a"))).toBeNull();
    expect(decryptSecret(SECRET, "garbage")).toBeNull();
    const s = encryptSecret(SECRET, "a");
    expect(decryptSecret(SECRET, s.slice(0, -3) + "AAA")).toBeNull();
  });
  it("needs a long enough secret", () => {
    expect(encryptionReady({})).toBe(false);
    expect(encryptionReady({ SETTINGS_ENCRYPTION_KEY: "short" })).toBe(false);
    expect(encryptionReady({ SETTINGS_ENCRYPTION_KEY: SECRET })).toBe(true);
    expect(() => encryptSecret("short", "a")).toThrow(/32/);
  });
});

describe("checkGatewayUrl", () => {
  it("accepts a key's own endpoint or the generic one on https", () => {
    expect(checkGatewayUrl(URL_OK)).toEqual({ ok: true, url: URL_OK });
    expect(checkGatewayUrl("https://gw.example.com/api/v1/run/").ok).toBe(true);
    expect(checkGatewayUrl(` ${URL_OK}/ `)).toEqual({ ok: true, url: URL_OK });
  });
  it("refuses other shapes, plain http, credentials and private addresses", () => {
    for (const bad of ["", "not a url", "http://gw.example.com/api/v1/run/x", "ftp://a/api/v1/run", "https://gw.example.com/other",
      "https://user:pw@gw.example.com/api/v1/run", "https://localhost/api/v1/run", "https://127.0.0.1/api/v1/run", "https://10.0.0.5/api/v1/run",
      "https://192.168.1.1/api/v1/run", "https://169.254.169.254/api/v1/run", "https://[::1]/api/v1/run", "https://gw.example.com/api/v1/run?x=1"]) {
      expect(checkGatewayUrl(bad).ok, bad).toBe(false);
    }
  });
});

describe("saved gateway settings", () => {
  const env = { SETTINGS_ENCRYPTION_KEY: SECRET };
  it("starts empty", async () => {
    expect(await readGatewaySettings(memKv(), env)).toEqual({ url: "", hasKey: false, keyHint: "", enabled: false, canStoreKey: true, source: "none", key: null });
  });
  it("saves the address and key (key encrypted), and reads them back", async () => {
    const kv = memKv();
    await saveGatewaySettings(kv, env, { url: URL_OK, key: "ck_live_abcdef1234", enabled: true });
    expect([...kv.data.values()].join("|")).not.toContain("ck_live_abcdef1234");
    const s = await readGatewaySettings(kv, env);
    expect(s).toMatchObject({ url: URL_OK, hasKey: true, keyHint: "1234", enabled: true, source: "saved", key: "ck_live_abcdef1234" });
  });
  it("keeps the saved key when a save leaves the key blank", async () => {
    const kv = memKv();
    await saveGatewaySettings(kv, env, { url: URL_OK, key: "ck_live_abcdef1234", enabled: false });
    await saveGatewaySettings(kv, env, { url: URL_OK, key: "", enabled: true });
    expect(await readGatewaySettings(kv, env)).toMatchObject({ key: "ck_live_abcdef1234", enabled: true });
  });
  it("refuses a bad address, a key that is not a gateway key, and storing a key without an encryption secret", async () => {
    const kv = memKv();
    await expect(saveGatewaySettings(kv, env, { url: "http://x/api/v1/run", key: "", enabled: false })).rejects.toThrow(/address/i);
    await expect(saveGatewaySettings(kv, env, { url: URL_OK, key: "sk-something", enabled: false })).rejects.toThrow(/ck_live_/);
    await expect(saveGatewaySettings(kv, {}, { url: URL_OK, key: "ck_live_abcdef1234", enabled: false })).rejects.toThrow(/SETTINGS_ENCRYPTION_KEY/);
  });
  it("lets the environment override what is saved, and can remove the saved key", async () => {
    const kv = memKv();
    await saveGatewaySettings(kv, env, { url: URL_OK, key: "ck_live_abcdef1234", enabled: true });
    const e2 = { ...env, GATEWAY_URL: "https://other.example.com/api/v1/run/aaaa", GATEWAY_KEY: "ck_live_envkey0000" };
    expect(await readGatewaySettings(kv, e2)).toMatchObject({ url: "https://other.example.com/api/v1/run/aaaa", key: "ck_live_envkey0000", source: "environment" });
    await clearGatewayKey(kv);
    expect(await readGatewaySettings(kv, env)).toMatchObject({ hasKey: false, key: null });
  });
  it("treats a key sealed with another secret as missing instead of crashing", async () => {
    const kv = memKv();
    await saveGatewaySettings(kv, env, { url: URL_OK, key: "ck_live_abcdef1234", enabled: true });
    expect(await readGatewaySettings(kv, { SETTINGS_ENCRYPTION_KEY: "z".repeat(40) })).toMatchObject({ hasKey: false, key: null });
  });
});
