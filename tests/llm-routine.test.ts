import { describe, expect, it, vi } from "vitest";
import { QuotaError } from "../src/jobs/logic";
import { backendsFor } from "../src/llm";
import { buildFireText, callbackToken, verifyCallbackToken } from "../src/llm/routine-protocol";
import { createRoutineBackend, type ResultReader } from "../src/llm/routine";

const ENV = {
  ROUTINE_FIRE_URL: "https://api.anthropic.com/v1/claude_code/routines/trig_ABC/fire",
  ROUTINE_TOKEN: "sk-ant-oat01-secret",
  ROUTINE_CALLBACK_SECRET: "shh-callback",
  ROUTINE_CALLBACK_URL: "https://app.example.com/api/llm/result",
};

describe("callback tokens", () => {
  it("verifies only the token made for that id and secret", () => {
    const t = callbackToken("s1", "id-1");
    expect(verifyCallbackToken("s1", "id-1", t)).toBe(true);
    expect(verifyCallbackToken("s1", "id-2", t)).toBe(false);
    expect(verifyCallbackToken("s2", "id-1", t)).toBe(false);
    expect(verifyCallbackToken("s1", "id-1", "")).toBe(false);
    expect(verifyCallbackToken("s1", "id-1", t.slice(0, -2))).toBe(false);
  });
});

describe("buildFireText", () => {
  it("packs the task and where to answer into JSON", () => {
    const text = buildFireText({ id: "i", token: "t", callbackUrl: "https://x/y", system: "sys", prompt: "do it" });
    expect(JSON.parse(text)).toEqual({ id: "i", token: "t", callbackUrl: "https://x/y", system: "sys", prompt: "do it" });
  });
  it("refuses a task too big for one routine call", () => {
    expect(() => buildFireText({ id: "i", token: "t", callbackUrl: "u", prompt: "x".repeat(70_000) })).toThrow(/too long/i);
  });
});

function fire(status = 200, body: unknown = { type: "routine_fire", claude_code_session_id: "session_1", claude_code_session_url: "https://claude.ai/code/session_1" }) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: status === 429 ? { "Retry-After": "120" } : {} }));
}
const sleepNow = async () => {};

describe("routine backend", () => {
  it("is available only when all four settings exist", () => {
    expect(createRoutineBackend({ env: ENV }).available()).toBe(true);
    for (const k of Object.keys(ENV)) expect(createRoutineBackend({ env: { ...ENV, [k]: "" } }).available()).toBe(false);
  });

  it("fires the routine with the task and returns the result the routine posts back", async () => {
    const f = fire();
    let polls = 0;
    const results: ResultReader = { get: async () => (++polls < 3 ? null : "the answer") };
    const b = createRoutineBackend({ env: ENV, fetch: f as never, results, sleep: sleepNow, newId: () => "req-1" });
    expect(await b.complete({ system: "S", prompt: "P" })).toBe("the answer");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(ENV.ROUTINE_FIRE_URL);
    const h = init.headers as Record<string, string>;
    expect(h.Authorization).toBe("Bearer sk-ant-oat01-secret");
    expect(h["anthropic-version"]).toBe("2023-06-01");
    expect(h["anthropic-beta"]).toBe("experimental-cc-routine-2026-04-01");
    const sent = JSON.parse(JSON.parse(init.body as string).text);
    expect(sent).toMatchObject({ id: "req-1", callbackUrl: ENV.ROUTINE_CALLBACK_URL, system: "S", prompt: "P" });
    expect(verifyCallbackToken(ENV.ROUTINE_CALLBACK_SECRET, "req-1", sent.token)).toBe(true);
    expect(JSON.stringify(sent)).not.toContain(ENV.ROUTINE_TOKEN);
    expect(JSON.stringify(sent)).not.toContain(ENV.ROUTINE_CALLBACK_SECRET);
  });

  it("does not retry the fire (a second call would start a second session)", async () => {
    const f = fire(500, { type: "error", error: { type: "api_error", message: "boom" } });
    const b = createRoutineBackend({ env: ENV, fetch: f as never, results: { get: async () => null }, sleep: sleepNow });
    await expect(b.complete({ prompt: "P" })).rejects.toThrow(/500/);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("turns a rate limit into a quota wait using Retry-After", async () => {
    const b = createRoutineBackend({ env: ENV, fetch: fire(429, { type: "error", error: { type: "rate_limit_error", message: "slow" } }) as never, results: { get: async () => null }, sleep: sleepNow });
    const e = await b.complete({ prompt: "P" }).catch((x) => x);
    expect(e).toBeInstanceOf(QuotaError);
  });

  it("explains a bad token without leaking it", async () => {
    const b = createRoutineBackend({ env: ENV, fetch: fire(401, { type: "error", error: { type: "authentication_error", message: "bad" } }) as never, results: { get: async () => null }, sleep: sleepNow });
    const e = (await b.complete({ prompt: "P" }).catch((x) => x)) as Error;
    expect(e.message).toMatch(/token/i);
    expect(e.message).not.toContain("sk-ant-oat01-secret");
  });

  it("gives up with the session link when no answer arrives in time", async () => {
    let now = 0;
    const b = createRoutineBackend({ env: { ...ENV, ROUTINE_TIMEOUT_MIN: "1" }, fetch: fire() as never, results: { get: async () => null }, sleep: async (ms) => { now += ms; }, now: () => now });
    await expect(b.complete({ prompt: "P" })).rejects.toThrow(/session_1/);
  });

  it("cannot look at pictures", async () => {
    const b = createRoutineBackend({ env: ENV, fetch: fire() as never, results: { get: async () => null }, sleep: sleepNow });
    await expect(b.complete({ prompt: "P", images: ["/a.png"] })).rejects.toThrow(/image/i);
  });
});

describe("backend registry", () => {
  it("knows the routine backend by name", () => {
    expect(backendsFor("write_story", undefined, { LLM_BACKENDS: "routine" }).map((b) => b.name)).toEqual(["routine"]);
  });
});
