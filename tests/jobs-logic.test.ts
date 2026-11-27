import { describe, expect, it } from "vitest";
import { JOB_TYPES, backoffSeconds, parseJob, tailAppend, QuotaError, classifyError } from "../src/jobs/logic";

describe("parseJob", () => {
  it("accepts an allowlisted type with a valid payload", () => {
    expect(parseJob("noop", { message: "hi" })).toEqual({ type: "noop", payload: { message: "hi" } });
  });
  it("rejects an unknown job type", () => {
    expect(() => parseJob("rm -rf", {})).toThrow(/unknown job type/);
  });
  it("rejects an invalid payload", () => {
    expect(() => parseJob("noop", { sleepMs: -5 })).toThrow();
  });
  it("lists the planned job types", () => {
    expect(JOB_TYPES).toContain("write_script");
    expect(JOB_TYPES).toContain("align");
  });
});

describe("tailAppend", () => {
  it("appends a line with a newline", () => expect(tailAppend("a\n", "b", 100)).toBe("a\nb\n"));
  it("keeps only the last max characters", () => {
    const out = tailAppend("x".repeat(50), "tail", 20);
    expect(out.length).toBe(20);
    expect(out.endsWith("tail\n")).toBe(true);
  });
});

describe("backoffSeconds", () => {
  it("grows with attempts and is capped", () => {
    expect(backoffSeconds(1)).toBe(30);
    expect(backoffSeconds(2)).toBe(60);
    expect(backoffSeconds(20)).toBe(1800);
  });
});

describe("classifyError", () => {
  it("marks QuotaError as quota with its retry time", () => {
    const at = new Date("2026-11-27T20:00:00Z");
    expect(classifyError(new QuotaError("limit", at))).toEqual({ kind: "quota", retryAt: at, message: "limit" });
  });
  it("marks anything else as failure", () => {
    expect(classifyError(new Error("boom"))).toEqual({ kind: "failure", message: "boom" });
    expect(classifyError("weird")).toEqual({ kind: "failure", message: "weird" });
  });
});
