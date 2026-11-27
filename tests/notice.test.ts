import { describe, expect, it } from "vitest";
import { CREATED_NOTICE_MS, recentlyCreated } from "../src/discover/notice";

const T = Date.parse("2026-11-28T12:00:00Z");
const job = (slug: string, finishedAt: number, extra: Record<string, unknown> = {}) => ({
  type: "download_video", status: "done", logTail: `downloading x\ncreated reel '${slug}' (1.0 MB), analyze queued`,
  updatedAt: new Date(finishedAt).toISOString(), ...extra,
});

describe("recentlyCreated", () => {
  const opened = T - 60_000;
  it("shows a reel finished during this visit, just now", () => {
    expect(recentlyCreated([job("my-reel", T - 2_000)], opened, T, new Set())).toEqual(["my-reel"]);
  });
  it("hides it after the time is up", () => {
    expect(recentlyCreated([job("my-reel", T - CREATED_NOTICE_MS - 1)], opened, T, new Set())).toEqual([]);
    expect(recentlyCreated([job("my-reel", T - CREATED_NOTICE_MS + 1)], opened, T, new Set())).toEqual(["my-reel"]);
  });
  it("never shows history from before this page was opened (a reload makes it vanish)", () => {
    expect(recentlyCreated([job("old", opened - 1_000)], opened, opened + 1_000, new Set())).toEqual([]);
  });
  it("hides a reel the user closed", () => {
    expect(recentlyCreated([job("a", T - 1000), job("b", T - 1000)], opened, T, new Set(["a"]))).toEqual(["b"]);
  });
  it("ignores other job types, unfinished jobs and jobs without a time", () => {
    expect(recentlyCreated([
      job("x", T - 1000, { type: "sync_source" }), job("y", T - 1000, { status: "running" }), job("z", T - 1000, { updatedAt: null }),
    ], opened, T, new Set())).toEqual([]);
  });
  it("ignores a bad date and a log with no slug, and lists each reel once", () => {
    expect(recentlyCreated([job("a", T - 1000, { updatedAt: "not a date" }), job("b", T - 1000, { logTail: "failed" })], opened, T, new Set())).toEqual([]);
    expect(recentlyCreated([job("dup", T - 1000), job("dup", T - 500)], opened, T, new Set())).toEqual(["dup"]);
  });
});
