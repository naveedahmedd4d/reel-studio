import { describe, expect, it } from "vitest";
import { CLOUD_SAFE_JOB_TYPES, drainQueue, parseJobTypes } from "../src/worker/drain-logic";

describe("parseJobTypes", () => {
  it("returns undefined (no filter) when the value is empty or missing", () => {
    expect(parseJobTypes(undefined)).toBeUndefined();
    expect(parseJobTypes("")).toBeUndefined();
    expect(parseJobTypes("  ")).toBeUndefined();
  });

  it("splits, trims and de-duplicates a comma list", () => {
    expect(parseJobTypes(" noop , align,noop ")).toEqual(["noop", "align"]);
  });

  it("rejects a type the worker does not know, so a typo can never widen the filter", () => {
    expect(() => parseJobTypes("noop,write_scripts")).toThrow(/unknown job type.*write_scripts/);
  });
});

describe("CLOUD_SAFE_JOB_TYPES", () => {
  it("never includes jobs that need the Mac or that platforms block from datacenters", () => {
    for (const t of ["voice_script", "voice_reel", "fetch_link", "fetch_transcript", "sync_source", "download_video", "download_audio"]) {
      expect(CLOUD_SAFE_JOB_TYPES).not.toContain(t);
    }
  });

  it("includes the media jobs a cloud worker is for", () => {
    for (const t of ["analyze", "write_script", "extract_story", "write_story", "narrate", "ingest_clips", "align", "build", "preview", "viral_run"]) {
      expect(CLOUD_SAFE_JOB_TYPES).toContain(t);
    }
  });
});

describe("drainQueue", () => {
  const clock = (times: number[]) => { let i = 0; return (): number => times[Math.min(i++, times.length - 1)] ?? 0; };

  it("runs until the queue is empty and reports what ran", async () => {
    const results = ["done", "failed", "done", null];
    const r = await drainQueue(async () => results.shift() ?? null, { maxJobs: 10 });
    expect(r).toEqual({ ran: 3, done: 2, failed: 1, stoppedBy: "empty" });
  });

  it("stops after maxJobs even when more work is waiting", async () => {
    let calls = 0;
    const r = await drainQueue(async () => (calls++, "done"), { maxJobs: 2 });
    expect(calls).toBe(2);
    expect(r.stoppedBy).toBe("max_jobs");
  });

  it("stops before starting a job once the deadline has passed", async () => {
    let calls = 0;
    const r = await drainQueue(async () => (calls++, "done"), { maxJobs: 10, deadlineMs: 1000, now: clock([0, 500, 1500]) });
    expect(calls).toBe(1);
    expect(r.stoppedBy).toBe("deadline");
  });

  it("counts a job deferred for quota as not done and not failed", async () => {
    const results = ["waiting_for_quota", null];
    const r = await drainQueue(async () => results.shift() ?? null, { maxJobs: 5 });
    expect(r).toEqual({ ran: 1, done: 0, failed: 0, stoppedBy: "empty" });
  });

  it("lets an error from the runner escape instead of hiding it", async () => {
    await expect(drainQueue(async () => { throw new Error("db down"); }, { maxJobs: 3 })).rejects.toThrow("db down");
  });
});
