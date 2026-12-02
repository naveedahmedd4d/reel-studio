import { describe, expect, it, vi } from "vitest";
import { clearApifyToken, readApifySettings, saveApifyToken, testApifyToken } from "../src/settings/apify";
import type { KeyValue } from "../src/settings/gateway";
import { getApifyToken, getLlmRuntime, setLlmRuntime } from "../src/llm/runtime";

const SECRET = "s".repeat(40);
const TOKEN = "apify_api_AbCdEf1234567890xyzQ";
const memKv = (): KeyValue & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, get: async (k) => data.get(k) ?? null, set: async (k, v) => { data.set(k, v); }, del: async (k) => { data.delete(k); } };
};
const env = { SETTINGS_ENCRYPTION_KEY: SECRET };

describe("saved Apify token", () => {
  it("starts empty", async () => {
    expect(await readApifySettings(memKv(), env)).toEqual({ hasToken: false, tokenHint: "", canStoreKey: true, source: "none", token: null });
  });
  it("saves the token encrypted and reads it back with a last-four hint", async () => {
    const kv = memKv();
    await saveApifyToken(kv, env, TOKEN);
    expect([...kv.data.values()].join("|")).not.toContain(TOKEN);
    expect(await readApifySettings(kv, env)).toMatchObject({ hasToken: true, tokenHint: "xyzQ", source: "saved", token: TOKEN });
  });
  it("trims spaces and refuses an empty, short or spaced token", async () => {
    const kv = memKv();
    await saveApifyToken(kv, env, `  ${TOKEN}\n`);
    expect((await readApifySettings(kv, env)).token).toBe(TOKEN);
    for (const bad of ["", "short", "has space in it 12345678901234567890", "x".repeat(300)]) {
      await expect(saveApifyToken(memKv(), env, bad)).rejects.toThrow(/token/i);
    }
  });
  it("needs the encryption secret to save", async () => {
    await expect(saveApifyToken(memKv(), {}, TOKEN)).rejects.toThrow(/SETTINGS_ENCRYPTION_KEY/);
  });
  it("lets the environment win, and can remove the saved token", async () => {
    const kv = memKv();
    await saveApifyToken(kv, env, TOKEN);
    expect(await readApifySettings(kv, { ...env, APIFY_TOKEN: "apify_api_fromenv0000000000000" })).toMatchObject({ source: "environment", token: "apify_api_fromenv0000000000000" });
    await clearApifyToken(kv);
    expect(await readApifySettings(kv, env)).toMatchObject({ hasToken: false, token: null });
  });
  it("treats a token sealed with another secret as missing", async () => {
    const kv = memKv();
    await saveApifyToken(kv, env, TOKEN);
    expect(await readApifySettings(kv, { SETTINGS_ENCRYPTION_KEY: "z".repeat(40) })).toMatchObject({ hasToken: false, token: null });
  });
});

describe("getApifyToken", () => {
  it("prefers the environment, then the token loaded from Settings", () => {
    setLlmRuntime({ gateway: null, gatewayFirst: false, apifyToken: "apify_api_saved00000000000000" });
    expect(getApifyToken({})).toBe("apify_api_saved00000000000000");
    expect(getApifyToken({ APIFY_TOKEN: " apify_api_env000000000000000 " })).toBe("apify_api_env000000000000000");
    setLlmRuntime({ gateway: null, gatewayFirst: false });
    expect(getApifyToken({})).toBe("");
    expect(getLlmRuntime().apifyToken ?? null).toBeNull();
  });
});

describe("testApifyToken", () => {
  const ok = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
  it("asks Apify who the token belongs to and never sends it anywhere else", async () => {
    const f = ok({ data: { username: "naveed", plan: { id: "FREE" } } });
    expect(await testApifyToken(TOKEN, f as never)).toEqual({ ok: true, username: "naveed", plan: "FREE" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.apify.com/v2/users/me");
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${TOKEN}`);
  });
  it("explains a rejected token and an unreachable Apify, without the token", async () => {
    const bad = await testApifyToken(TOKEN, ok({ error: { type: "token-not-valid" } }, 401) as never);
    expect(bad).toMatchObject({ ok: false });
    expect(JSON.stringify(bad)).not.toContain(TOKEN);
    expect((bad as { reason: string }).reason).toMatch(/rejected|not valid/i);
    const down = await testApifyToken(TOKEN, vi.fn(async () => { throw new Error("offline"); }) as never);
    expect(down).toMatchObject({ ok: false });
  });
});
