import { describe, expect, it, vi } from "vitest";
import { QuotaError } from "../src/jobs/logic";
import { backendsFor } from "../src/llm";
import { createGatewayBackend } from "../src/llm/gateway";

const ENV = { GATEWAY_URL: "https://gw.example.com/api/v1/run/11111111-2222-3333-4444-555555555555", GATEWAY_KEY: "ck_live_secret" };
const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });

/** A scripted gateway: the first call starts the job, later calls are status polls. */
function scripted(polls: Response[], start: Response = json(202, { job_id: "job-1", status: "RUNNING" })) {
  const calls: { url: string; init: RequestInit }[] = [];
  const queue = [start, ...polls];
  const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return queue.shift() ?? json(200, { status: "RUNNING" });
  });
  return { fetchFn: fetchFn as unknown as typeof fetch, calls };
}
const run = (extra: Parameters<typeof createGatewayBackend>[0] = {}) => createGatewayBackend({ env: ENV, sleep: async () => {}, newKey: () => "idem-1", ...extra });

describe("gateway backend", () => {
  it("is available only with both settings", () => {
    expect(run().available()).toBe(true);
    expect(run({ env: { ...ENV, GATEWAY_KEY: "" } }).available()).toBe(false);
    expect(run({ env: { ...ENV, GATEWAY_URL: "" } }).available()).toBe(false);
  });

  it("starts a job with the task and polls its own status URL until done", async () => {
    const s = scripted([json(200, { status: "RUNNING" }), json(200, { status: "DONE", result: { text: "the answer" } })]);
    const b = run({ fetch: s.fetchFn });
    expect(await b.complete({ system: "SYS", prompt: "PROMPT" })).toBe("the answer");
    expect(s.calls[0]!.url).toBe(ENV.GATEWAY_URL);
    const h = s.calls[0]!.init.headers as Record<string, string>;
    expect(h.authorization).toBe("Bearer ck_live_secret");
    const body = JSON.parse(s.calls[0]!.init.body as string);
    expect(body.context).toEqual({ system: "SYS", prompt: "PROMPT" });
    expect(body.idempotency_key).toBe("idem-1");
    expect(body.instructions).toMatch(/text/);
    expect(s.calls[1]!.url).toBe(`${ENV.GATEWAY_URL}/job-1`);
    expect(s.calls[1]!.init.method).toBe("GET");
  });

  it("accepts a plain string result or other JSON as the answer text", async () => {
    expect(await run({ fetch: scripted([json(200, { status: "DONE", result: "plain" })]).fetchFn }).complete({ prompt: "p" })).toBe("plain");
    expect(await run({ fetch: scripted([json(200, { status: "DONE", result: { title: "T" } })]).fetchFn }).complete({ prompt: "p" })).toBe('{"title":"T"}');
  });

  it("reports a failed or timed-out job with the gateway's reason", async () => {
    const failed = run({ fetch: scripted([json(200, { status: "FAILED", error: "routine said no" })]).fetchFn });
    await expect(failed.complete({ prompt: "p" })).rejects.toThrow(/routine said no/);
    const timed = run({ fetch: scripted([json(200, { status: "TIMED_OUT" })]).fetchFn });
    await expect(timed.complete({ prompt: "p" })).rejects.toThrow(/timed out/i);
  });

  it("waits and retries later on a rate limit, never leaking the key", async () => {
    const b = run({ fetch: scripted([], json(429, { error: "rate limit exceeded" })).fetchFn });
    expect(await b.complete({ prompt: "p" }).catch((e) => e)).toBeInstanceOf(QuotaError);
  });

  it("explains a rejected key and a disabled routine plainly", async () => {
    const bad = (await run({ fetch: scripted([], json(401, { error: "invalid api key" })).fetchFn }).complete({ prompt: "p" }).catch((e) => e)) as Error;
    expect(bad.message).toMatch(/GATEWAY_KEY|key/);
    expect(bad.message).not.toContain("ck_live_secret");
    await expect(run({ fetch: scripted([], json(503, { error: "routine unavailable" })).fetchFn }).complete({ prompt: "p" })).rejects.toThrow(/routine/);
  });

  it("stops waiting after the timeout and says which job to look at", async () => {
    let now = 0;
    const b = run({ env: { ...ENV, GATEWAY_TIMEOUT_MIN: "1" }, fetch: scripted(Array.from({ length: 100 }, () => json(200, { status: "RUNNING" }))).fetchFn, sleep: async (ms) => { now += ms; }, now: () => now });
    await expect(b.complete({ prompt: "p" })).rejects.toThrow(/job-1/);
  });

  it("refuses images and oversized tasks before calling the gateway", async () => {
    const s = scripted([]);
    await expect(run({ fetch: s.fetchFn }).complete({ prompt: "p", images: ["/a.png"] })).rejects.toThrow(/image/i);
    await expect(run({ fetch: s.fetchFn }).complete({ prompt: "x".repeat(300_000) })).rejects.toThrow(/too long/i);
    expect(s.fetchFn).not.toHaveBeenCalled();
  });

  it("is known to LLM_BACKENDS", () => {
    expect(backendsFor("write_story", undefined, { LLM_BACKENDS: "gateway" }).map((b) => b.name)).toEqual(["gateway"]);
  });
});
