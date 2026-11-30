import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuotaError } from "../src/jobs/logic";
import { backendsFor } from "../src/llm";
import { createAnthropicApiBackend } from "../src/llm/anthropic-api";

describe("backendsFor with LLM_BACKENDS", () => {
  const names = (task: string, env: Record<string, string | undefined>) => backendsFor(task, undefined, env).map((b) => b.name);

  it("keeps the built-in order when the setting is empty or missing", () => {
    expect(names("write_script", {})).toEqual(["claude-cli"]);
    expect(names("write_script", { LLM_BACKENDS: "" })).toEqual(["claude-cli"]);
    expect(names("write_script", { LLM_BACKENDS: "  " })).toEqual(["claude-cli"]);
    expect(names("clean_transcript", {})).toEqual(["openrouter", "claude-cli"]);
  });

  it("uses the listed order for every task, trimming spaces", () => {
    const env = { LLM_BACKENDS: " anthropic-api , claude-cli " };
    expect(names("write_script", env)).toEqual(["anthropic-api", "claude-cli"]);
    expect(names("extract_story", env)).toEqual(["anthropic-api", "claude-cli"]);
  });

  it("can pick a single backend", () => {
    expect(names("write_story", { LLM_BACKENDS: "anthropic-api" })).toEqual(["anthropic-api"]);
  });

  it("refuses an unknown backend name and lists the known ones", () => {
    expect(() => backendsFor("write_script", undefined, { LLM_BACKENDS: "claude-cli,gpt" })).toThrow(/unknown.*gpt.*anthropic-api.*claude-cli.*openrouter/is);
  });
});

type Reply = { content: { type: string; text?: string }[]; stop_reason: string | null; stop_details?: { category?: string | null; explanation?: string | null } | null };
const ok = (text: string): Reply => ({ content: [{ type: "text", text }], stop_reason: "end_turn" });

function fakeClient(reply: Reply | Error) {
  const create = vi.fn(async (_body: Record<string, unknown>) => {
    if (reply instanceof Error) throw reply;
    return reply;
  });
  return { create, client: { beta: { messages: { create } } } };
}

describe("anthropic-api backend", () => {
  const KEY = "sk-ant-api03-SECRETSECRETSECRET";
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), "rs-llm-")); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("is available only when ANTHROPIC_API_KEY is set", () => {
    expect(createAnthropicApiBackend({ env: {}, client: fakeClient(ok("x")).client }).available()).toBe(false);
    expect(createAnthropicApiBackend({ env: { ANTHROPIC_API_KEY: "  " }, client: fakeClient(ok("x")).client }).available()).toBe(false);
    expect(createAnthropicApiBackend({ env: { ANTHROPIC_API_KEY: KEY }, client: fakeClient(ok("x")).client }).available()).toBe(true);
  });

  it("sends the prompt to Opus 5.5 with refusal fallbacks on, and returns the text", async () => {
    const f = fakeClient({ content: [{ type: "thinking" }, { type: "text", text: '{"ok":' }, { type: "text", text: "true}" }], stop_reason: "end_turn" });
    const text = await createAnthropicApiBackend({ env: { ANTHROPIC_API_KEY: KEY }, client: f.client }).complete({ system: "be brief", prompt: "hello" });
    expect(text).toBe('{"ok":true}');
    const body = f.create.mock.calls[0]![0];
    expect(body).toMatchObject({
      model: "claude-opus-5-5", max_tokens: 16000, system: "be brief",
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      messages: [{ role: "user", content: [{ type: "text", text: "hello" }] }],
    });
  });

  it("takes the model and effort from the environment, and ignores a bad effort", async () => {
    const f = fakeClient(ok("x"));
    await createAnthropicApiBackend({ env: { ANTHROPIC_API_KEY: KEY, ANTHROPIC_MODEL: "claude-sonnet-5-5", ANTHROPIC_EFFORT: "high" }, client: f.client }).complete({ prompt: "p" });
    expect(f.create.mock.calls[0]![0]).toMatchObject({ model: "claude-sonnet-5-5", output_config: { effort: "high" } });
    const g = fakeClient(ok("x"));
    await createAnthropicApiBackend({ env: { ANTHROPIC_API_KEY: KEY, ANTHROPIC_EFFORT: "extreme" }, client: g.client }).complete({ prompt: "p" });
    expect(g.create.mock.calls[0]![0]).not.toHaveProperty("output_config");
  });

  it("attaches images as base64 before the text, with the right media type", async () => {
    const png = path.join(dir, "a.png"); const jpg = path.join(dir, "b.jpg");
    writeFileSync(png, Buffer.from([1, 2, 3])); writeFileSync(jpg, Buffer.from([4, 5]));
    const f = fakeClient(ok("x"));
    await createAnthropicApiBackend({ env: { ANTHROPIC_API_KEY: KEY }, client: f.client }).complete({ prompt: "look", images: [png, jpg] });
    const content = (f.create.mock.calls[0]![0].messages as { content: unknown[] }[])[0]!.content;
    expect(content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: Buffer.from([1, 2, 3]).toString("base64") } },
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: Buffer.from([4, 5]).toString("base64") } },
      { type: "text", text: "look" },
    ]);
  });

  it("rejects an image type it cannot send, before calling the API", async () => {
    const f = fakeClient(ok("x"));
    const gif = path.join(dir, "c.bmp"); writeFileSync(gif, "x");
    await expect(createAnthropicApiBackend({ env: { ANTHROPIC_API_KEY: KEY }, client: f.client }).complete({ prompt: "p", images: [gif] })).rejects.toThrow(/image type/i);
    expect(f.create).not.toHaveBeenCalled();
  });

  it("turns a refusal into an error that names the category", async () => {
    const f = fakeClient({ content: [], stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber", explanation: "no" } as never });
    await expect(createAnthropicApiBackend({ env: { ANTHROPIC_API_KEY: KEY }, client: f.client }).complete({ prompt: "p" })).rejects.toThrow(/declined.*cyber/i);
  });

  it("turns a cut-off reply into an error instead of returning half a script", async () => {
    const f = fakeClient({ content: [{ type: "text", text: '{"lines": [' }], stop_reason: "max_tokens" });
    await expect(createAnthropicApiBackend({ env: { ANTHROPIC_API_KEY: KEY }, client: f.client }).complete({ prompt: "p" })).rejects.toThrow(/cut off/i);
  });

  it("treats a rate limit as a quota wait, using retry-after", async () => {
    const err = Anthropic.APIError.generate(429, { type: "error", error: { type: "rate_limit_error", message: "slow down" } }, "slow down", new Headers({ "retry-after": "90" }));
    const before = Date.now();
    const caught = await createAnthropicApiBackend({ env: { ANTHROPIC_API_KEY: KEY }, client: fakeClient(err).client }).complete({ prompt: "p" }).catch((e) => e);
    expect(caught).toBeInstanceOf(QuotaError);
    expect((caught as QuotaError).retryAt.getTime() - before).toBeGreaterThanOrEqual(89_000);
    expect((caught as QuotaError).retryAt.getTime() - before).toBeLessThan(95_000);
  });

  it("waits an hour when a rate limit has no retry-after", async () => {
    const err = Anthropic.APIError.generate(429, { type: "error", error: { type: "rate_limit_error", message: "x" } }, "x", new Headers());
    const caught = await createAnthropicApiBackend({ env: { ANTHROPIC_API_KEY: KEY }, client: fakeClient(err).client }).complete({ prompt: "p" }).catch((e) => e);
    expect((caught as QuotaError).retryAt.getTime() - Date.now()).toBeGreaterThan(3_500_000);
  });

  it("explains a rejected key without ever printing it", async () => {
    const err = Anthropic.APIError.generate(401, { type: "error", error: { type: "authentication_error", message: `invalid x-api-key ${KEY}` } }, `invalid x-api-key ${KEY}`, new Headers());
    const caught = await createAnthropicApiBackend({ env: { ANTHROPIC_API_KEY: KEY }, client: fakeClient(err).client }).complete({ prompt: "p" }).catch((e) => e);
    expect((caught as Error).message).toMatch(/ANTHROPIC_API_KEY/);
    expect((caught as Error).message).not.toContain(KEY);
  });

  it("reports other API errors with their status, trimmed, and never with the key", async () => {
    const err = Anthropic.APIError.generate(500, { type: "error", error: { type: "api_error", message: `boom ${KEY} ${"x".repeat(500)}` } }, `boom ${KEY} ${"x".repeat(500)}`, new Headers());
    const caught = await createAnthropicApiBackend({ env: { ANTHROPIC_API_KEY: KEY }, client: fakeClient(err).client }).complete({ prompt: "p" }).catch((e) => e);
    expect((caught as Error).message).toMatch(/500/);
    expect((caught as Error).message.length).toBeLessThan(400);
    expect((caught as Error).message).not.toContain(KEY);
  });
});
