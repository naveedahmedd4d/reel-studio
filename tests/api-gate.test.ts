import { beforeEach, describe, expect, it, vi } from "vitest";
import { COOKIE, newSecret, signSession } from "../src/auth/session";

const secretRef: { value: string | null } = { value: null };
vi.mock("../src/db/client", () => ({ getDb: () => ({ db: {} }) }));
vi.mock("../src/auth/store", () => ({ getSessionSecret: async () => secretRef.value }));

const { handle } = await import("../src/lib/api");
const { hasValidSession } = await import("../src/auth/guard");

const req = (headers: Record<string, string> = {}) => new Request("http://127.0.0.1:3000/api/x", { headers: { host: "127.0.0.1:3000", ...headers } });
const cookie = (token: string) => ({ cookie: `${COOKIE}=${encodeURIComponent(token)}` });
const ok = async () => Response.json({ secret: "data" });

beforeEach(() => { secretRef.value = null; });

describe("hasValidSession", () => {
  it("accepts a token signed with the current secret", async () => {
    secretRef.value = newSecret();
    expect(await hasValidSession(`${COOKIE}=${encodeURIComponent(signSession(secretRef.value))}`)).toBe(true);
  });
  it("rejects a token signed with another secret (for example after a password change)", async () => {
    secretRef.value = newSecret();
    expect(await hasValidSession(`${COOKIE}=${encodeURIComponent(signSession(newSecret()))}`)).toBe(false);
  });
  it("rejects every token while no password exists yet", async () => {
    secretRef.value = null;
    expect(await hasValidSession(`${COOKIE}=${encodeURIComponent(signSession("anything"))}`)).toBe(false);
  });
  it("rejects a missing, empty or expired cookie", async () => {
    secretRef.value = newSecret();
    expect(await hasValidSession(null)).toBe(false);
    expect(await hasValidSession("")).toBe(false);
    expect(await hasValidSession(`${COOKIE}=${encodeURIComponent(signSession(secretRef.value, Date.now() - 30 * 86_400_000))}`)).toBe(false);
  });
});

describe("handle: the login gate on API routes", () => {
  it("answers 401 without a session and never runs the route", async () => {
    secretRef.value = newSecret();
    const fn = vi.fn(ok);
    const res = await handle(req(), fn);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Please log in first." });
    expect(fn).not.toHaveBeenCalled();
  });
  it("answers 401 for a forged cookie", async () => {
    secretRef.value = newSecret();
    const fn = vi.fn(ok);
    expect((await handle(req(cookie("v1.9999999999999.deadbeef")), fn)).status).toBe(401);
    expect(fn).not.toHaveBeenCalled();
  });
  it("answers 401 for everything while no password exists", async () => {
    const fn = vi.fn(ok);
    expect((await handle(req(), fn)).status).toBe(401);
    expect(fn).not.toHaveBeenCalled();
  });
  it("runs the route for a valid session", async () => {
    secretRef.value = newSecret();
    const fn = vi.fn(ok);
    const res = await handle(req(cookie(signSession(secretRef.value))), fn);
    expect(res.status).toBe(200);
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it("lets a public route (login, setup, logout) run without a session", async () => {
    const fn = vi.fn(ok);
    expect((await handle(req(), fn, { public: true })).status).toBe(200);
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it("still refuses a non-local host, even with a valid session and on public routes", async () => {
    secretRef.value = newSecret();
    const fn = vi.fn(ok);
    const foreign = new Request("http://evil.example/api/x", { headers: { host: "evil.example", ...cookie(signSession(secretRef.value)) } });
    expect((await handle(foreign, fn)).status).toBe(403);
    expect((await handle(foreign, fn, { public: true })).status).toBe(403);
    expect(fn).not.toHaveBeenCalled();
  });
  it("still refuses a cross-site request even with a valid session", async () => {
    secretRef.value = newSecret();
    const fn = vi.fn(ok);
    const res = await handle(req({ ...cookie(signSession(secretRef.value)), "sec-fetch-site": "cross-site" }), fn);
    expect(res.status).toBe(403);
    expect(fn).not.toHaveBeenCalled();
  });
});
