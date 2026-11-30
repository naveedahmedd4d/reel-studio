import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { makeExtHandler, type ExtToken } from "../src/ext/guard";
import { allowedOrigin, bearerToken, corsHeaders, hashToken, looksLikeToken, newToken } from "../src/ext/token";
import { HttpError } from "../src/lib/security";

const EXT_ID = "a".repeat(32);
const ORIGIN = `chrome-extension://${EXT_ID}`;

describe("newToken", () => {
  it("makes a long random token with a readable prefix and a hash that is not the token", () => {
    const t = newToken();
    expect(looksLikeToken(t.token)).toBe(true);
    expect(t.token.length).toBeGreaterThanOrEqual(47);
    expect(t.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(t.hash).not.toContain(t.token);
    expect(t.token.startsWith(t.prefix.replace("…", ""))).toBe(true);
    expect(t.prefix.length).toBeLessThan(16);
  });

  it("never repeats", () => {
    const seen = new Set(Array.from({ length: 200 }, () => newToken().token));
    expect(seen.size).toBe(200);
  });

  it("hashes the same token to the same value, and different tokens differently", () => {
    const a = newToken();
    expect(hashToken(a.token)).toBe(a.hash);
    expect(hashToken(a.token)).not.toBe(hashToken(newToken().token));
  });
});

describe("looksLikeToken / bearerToken", () => {
  const t = newToken().token;

  it("accepts only the exact token shape", () => {
    expect(looksLikeToken(t)).toBe(true);
    for (const bad of ["", "rsx_short", "abc", `${t}x`, t.replace("rsx_", "xxx_"), ` ${t}`, `${t}\n`, "rsx_" + "!".repeat(43)]) expect(looksLikeToken(bad), bad).toBe(false);
  });

  it("reads a Bearer header, ignoring letter case of the word Bearer", () => {
    expect(bearerToken(`Bearer ${t}`)).toBe(t);
    expect(bearerToken(`bearer ${t}`)).toBe(t);
  });

  it("returns null for anything else", () => {
    for (const h of [null, "", `Basic ${t}`, "Bearer", "Bearer nonsense", `Bearer ${t} extra`, t]) expect(bearerToken(h), String(h)).toBeNull();
  });
});

describe("allowedOrigin / corsHeaders", () => {
  it("allows any Chrome extension origin by default, nothing else", () => {
    expect(allowedOrigin(ORIGIN, {})).toBe(ORIGIN);
    for (const o of [null, "", "https://evil.com", "http://localhost:3000", "chrome-extension://short", `chrome-extension://${"z".repeat(32)}`, `${ORIGIN}/x`]) expect(allowedOrigin(o, {}), String(o)).toBeNull();
  });

  it("can be limited to named extensions with EXTENSION_ORIGINS", () => {
    const other = `chrome-extension://${"b".repeat(32)}`;
    const env = { EXTENSION_ORIGINS: ` ${ORIGIN} , ` };
    expect(allowedOrigin(ORIGIN, env)).toBe(ORIGIN);
    expect(allowedOrigin(other, env)).toBeNull();
  });

  it("sends the headers the extension needs, without allowing cookies", () => {
    const h = corsHeaders(ORIGIN, {});
    expect(h["Access-Control-Allow-Origin"]).toBe(ORIGIN);
    expect(h["Access-Control-Allow-Headers"]).toMatch(/Authorization/);
    expect(h["Access-Control-Allow-Credentials"]).toBeUndefined();
    expect(h.Vary).toMatch(/Origin/);
  });

  it("sends no allow headers to other origins", () => {
    const h = corsHeaders("https://evil.com", {});
    expect(h["Access-Control-Allow-Origin"]).toBeUndefined();
    expect(h.Vary).toMatch(/Origin/);
  });
});

describe("makeExtHandler", () => {
  const good = newToken().token;
  const row: ExtToken = { id: 7, name: "my laptop", scopes: ["extension"] };
  const authenticate = vi.fn(async (t: string) => (t === good ? row : null));
  const handleExt = makeExtHandler(authenticate);
  const req = (headers: Record<string, string> = {}, method = "GET") => new Request("https://app.example.com/api/ext/whoami", { method, headers });
  const ok = async (t: ExtToken) => Response.json({ name: t.name });

  it("answers a preflight from an allowed extension without needing a token", async () => {
    const res = await handleExt(req({ Origin: ORIGIN, "Access-Control-Request-Method": "POST" }, "OPTIONS"), ok, { scope: "extension" });
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    expect(res.headers.get("Access-Control-Allow-Methods")).toMatch(/POST/);
  });

  it("gives a preflight from any other origin no permission headers", async () => {
    const res = await handleExt(req({ Origin: "https://evil.com" }, "OPTIONS"), ok, { scope: "extension" });
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("runs the route with the token's details and adds CORS headers to the answer", async () => {
    const res = await handleExt(req({ Authorization: `Bearer ${good}`, Origin: ORIGIN }), ok, { scope: "extension" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: "my laptop" });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
  });

  it("says 401 without a token, with an unknown token, and for a cookie alone (no session login here)", async () => {
    const cases: Record<string, string>[] = [{}, { Authorization: `Bearer ${newToken().token}` }, { Authorization: "Bearer junk" }, { Cookie: "session=anything" }];
    for (const headers of cases) {
      const res = await handleExt(req(headers), ok, { scope: "extension" });
      expect(res.status, JSON.stringify(headers)).toBe(401);
    }
  });

  it("does not even look a malformed token up", async () => {
    authenticate.mockClear();
    await handleExt(req({ Authorization: "Bearer junk" }), ok, { scope: "extension" });
    expect(authenticate).not.toHaveBeenCalled();
  });

  it("gives the same 401 message whether the token is unknown or missing, and never echoes the token", async () => {
    const bad = newToken().token;
    const a = await (await handleExt(req({ Authorization: `Bearer ${bad}` }), ok, { scope: "extension" })).json();
    const b = await (await handleExt(req(), ok, { scope: "extension" })).json();
    expect(a).toEqual(b);
    expect(JSON.stringify(a)).not.toContain(bad);
  });

  it("says 403 when the token lacks the scope", async () => {
    const weak = makeExtHandler(async () => ({ id: 1, name: "x", scopes: [] }));
    const res = await weak(req({ Authorization: `Bearer ${good}` }), ok, { scope: "extension" });
    expect(res.status).toBe(403);
  });

  it("lets the 401 reach an allowed extension, so it can show 'pair again'", async () => {
    const res = await handleExt(req({ Origin: ORIGIN }), ok, { scope: "extension" });
    expect(res.status).toBe(401);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
  });

  it("turns route errors into clean JSON", async () => {
    const h = { Authorization: `Bearer ${good}` };
    expect((await handleExt(req(h), async () => { throw new HttpError(409, "already running"); }, { scope: "extension" })).status).toBe(409);
    expect((await handleExt(req(h), async () => { z.object({ a: z.string() }).parse({}); return new Response(); }, { scope: "extension" })).status).toBe(400);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await handleExt(req(h), async () => { throw new Error("db password is hunter2"); }, { scope: "extension" });
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("hunter2");
  });
});
