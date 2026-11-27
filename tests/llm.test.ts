import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { QuotaError } from "../src/jobs/logic";
import { extractJson, llm, type Backend } from "../src/llm";
import { detectQuota, parseCliOutput } from "../src/llm/claude-cli";

const schema = z.object({ ok: z.boolean() });
const backend = (name: string, replies: (string | Error)[], available = true): Backend => {
  const queue = [...replies];
  return {
    name,
    available: () => available,
    complete: vi.fn(async () => {
      const next = queue.shift();
      if (next instanceof Error) throw next;
      return next ?? "";
    }),
  };
};

describe("extractJson", () => {
  it("parses plain JSON", () => expect(extractJson('{"ok":true}')).toEqual({ ok: true }));
  it("strips a code fence", () => expect(extractJson('```json\n{"ok":true}\n```')).toEqual({ ok: true }));
  it("finds JSON inside surrounding prose", () => expect(extractJson('Sure! {"ok":true} Hope that helps')).toEqual({ ok: true }));
  it("throws when there is no JSON", () => expect(() => extractJson("nothing here")).toThrow(/no JSON/));
});

describe("llm", () => {
  it("returns validated output from the first backend", async () => {
    const a = backend("a", ['{"ok":true}']);
    expect(await llm({ task: "write_script", prompt: "p", schema, backends: [a] })).toEqual({ ok: true });
  });
  it("retries once with the validation error when output is invalid", async () => {
    const a = backend("a", ['{"ok":"yes"}', '{"ok":true}']);
    expect(await llm({ task: "t", prompt: "p", schema, backends: [a] })).toEqual({ ok: true });
    expect(a.complete).toHaveBeenCalledTimes(2);
    const secondPrompt = (a.complete as any).mock.calls[1][0].prompt as string;
    expect(secondPrompt).toMatch(/did not match/i);
  });
  it("falls back to the next backend when one fails", async () => {
    const a = backend("a", [new Error("down")]);
    const b = backend("b", ['{"ok":true}']);
    expect(await llm({ task: "t", prompt: "p", schema, backends: [a, b] })).toEqual({ ok: true });
  });
  it("skips unavailable backends", async () => {
    const a = backend("a", ['{"ok":true}'], false);
    const b = backend("b", ['{"ok":true}']);
    await llm({ task: "t", prompt: "p", schema, backends: [a, b] });
    expect(a.complete).not.toHaveBeenCalled();
  });
  it("falls back on quota, and rethrows QuotaError when nothing else is left", async () => {
    const at = new Date("2026-11-27T20:00:00Z");
    const a = backend("a", [new QuotaError("limit", at)]);
    const b = backend("b", ['{"ok":true}']);
    expect(await llm({ task: "t", prompt: "p", schema, backends: [a, b] })).toEqual({ ok: true });
    const c = backend("c", [new QuotaError("limit", at)]);
    await expect(llm({ task: "t", prompt: "p", schema, backends: [c] })).rejects.toBeInstanceOf(QuotaError);
  });
  it("throws a clear error when no backend is available", async () => {
    await expect(llm({ task: "t", prompt: "p", schema, backends: [backend("a", [], false)] })).rejects.toThrow(/no available backend/i);
  });
});

describe("claude-cli helpers", () => {
  it("reads the result field from CLI JSON", () => {
    expect(parseCliOutput(JSON.stringify({ type: "result", is_error: false, result: '{"ok":true}' }))).toBe('{"ok":true}');
  });
  it("throws QuotaError when the CLI reports a usage limit", () => {
    const out = JSON.stringify({ is_error: true, result: "Claude AI usage limit reached" });
    expect(() => parseCliOutput(out)).toThrow(QuotaError);
  });
  it("throws a plain error for other CLI errors", () => {
    expect(() => parseCliOutput(JSON.stringify({ is_error: true, result: "bad request" }))).toThrow(/bad request/);
  });
  it("detects quota wording", () => {
    expect(detectQuota("5-hour limit reached")).toBe(true);
    expect(detectQuota("Rate limit exceeded")).toBe(true);
    expect(detectQuota("all good")).toBe(false);
  });
});
