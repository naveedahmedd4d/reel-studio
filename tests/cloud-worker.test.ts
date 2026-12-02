import { describe, expect, it, vi } from "vitest";
import { CLOUD_JOB_TYPES, LLM_JOB_TYPES, buildDispatch, cloudBlocker, cloudMode, claimableTypes, triggerCloudWorker } from "../src/worker/cloud";
import { JOB_TYPES } from "../src/jobs/logic";

const ENV = { CLOUD_WORKER_REPO: "owner/repo", CLOUD_WORKER_TOKEN: "github_pat_secret" };

describe("cloud job types", () => {
  it("are real job types, and leave out what needs a Mac or is blocked from datacenters", () => {
    for (const t of CLOUD_JOB_TYPES) expect(JOB_TYPES).toContain(t);
    for (const t of ["voice_script", "voice_reel", "fetch_link", "fetch_transcript", "sync_source", "download_video", "download_audio"]) {
      expect(CLOUD_JOB_TYPES).not.toContain(t);
    }
  });
  it("include the reel pipeline from analyze to build", () => {
    for (const t of ["analyze", "write_script", "extract_story", "write_story", "narrate", "ingest_clips", "align", "build", "preview", "viral_run"]) expect(CLOUD_JOB_TYPES).toContain(t);
  });
  it("list the writing jobs that need a language model", () => {
    expect([...LLM_JOB_TYPES].sort()).toEqual(["extract_story", "write_script", "write_story"]);
  });
});

describe("cloudMode", () => {
  it("is on only when the repo and token are both set", () => {
    expect(cloudMode(ENV)).toBe(true);
    expect(cloudMode({ CLOUD_WORKER_REPO: "owner/repo" })).toBe(false);
    expect(cloudMode({ CLOUD_WORKER_TOKEN: "x" })).toBe(false);
    expect(cloudMode({})).toBe(false);
  });
  it("rejects a repo that is not owner/name", () => {
    expect(cloudMode({ CLOUD_WORKER_REPO: "not a repo", CLOUD_WORKER_TOKEN: "x" })).toBe(false);
    expect(cloudMode({ CLOUD_WORKER_REPO: "../x/y", CLOUD_WORKER_TOKEN: "x" })).toBe(false);
  });
});

describe("cloudBlocker", () => {
  const ok = { cloud: true, gatewayReady: true };
  it("allows everything in local mode", () => {
    expect(cloudBlocker("fetch_transcript", { cloud: false, gatewayReady: false })).toBeNull();
    expect(cloudBlocker("write_story", { cloud: false, gatewayReady: false })).toBeNull();
  });
  it("refuses Mac-only steps in cloud mode with a plain reason", () => {
    expect(cloudBlocker("fetch_transcript", ok)).toMatch(/Mac|paste/i);
    expect(cloudBlocker("voice_reel", ok)).toMatch(/Mac/i);
    for (const t of ["fetch_link", "download_video", "download_audio", "sync_source"]) expect(cloudBlocker(t, ok), t).toMatch(/Mac.*New reel|New reel/);
  });
  it("needs the gateway for writing steps in cloud mode", () => {
    expect(cloudBlocker("write_story", { cloud: true, gatewayReady: false })).toMatch(/gateway/i);
    expect(cloudBlocker("write_story", ok)).toBeNull();
    expect(cloudBlocker("build", { cloud: true, gatewayReady: false })).toBeNull();
  });
});

describe("buildDispatch", () => {
  it("asks GitHub to run the worker workflow with storage on and lets the runner pick its job types", () => {
    const d = buildDispatch(ENV, "build")!;
    expect(d.url).toBe("https://api.github.com/repos/owner/repo/actions/workflows/worker.yml/dispatches");
    const h = d.init.headers as Record<string, string>;
    expect(h.authorization).toBe("Bearer github_pat_secret");
    expect(h.accept).toBe("application/vnd.github+json");
    const body = JSON.parse(d.init.body as string);
    expect(body.ref).toBe("main");
    expect(body.inputs.use_storage).toBe("true");
    expect(body.inputs.job_types).toBeUndefined();
    expect(body.inputs.with_whisper).toBe("false");
  });
  it("installs Whisper only for an analyze job", () => {
    expect(JSON.parse(buildDispatch(ENV, "analyze")!.init.body as string).inputs.with_whisper).toBe("true");
  });
  it("uses CLOUD_WORKER_REF and returns null when cloud mode is off", () => {
    expect(JSON.parse(buildDispatch({ ...ENV, CLOUD_WORKER_REF: "release" }, "build")!.init.body as string).ref).toBe("release");
    expect(buildDispatch({}, "build")).toBeNull();
  });
});

describe("triggerCloudWorker", () => {
  it("reports success on 204", async () => {
    const f = vi.fn(async () => new Response(null, { status: 204 }));
    expect(await triggerCloudWorker(ENV, "build", f as never)).toEqual({ ok: true });
  });
  it("never throws and never leaks the token", async () => {
    const bad = vi.fn(async () => new Response(JSON.stringify({ message: "Bad credentials github_pat_secret" }), { status: 401 }));
    const r = await triggerCloudWorker(ENV, "build", bad as never);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("github_pat_secret");
    expect(r.reason).toMatch(/401|token/i);
    const boom = vi.fn(async () => { throw new Error("network down"); });
    expect((await triggerCloudWorker(ENV, "build", boom as never)).ok).toBe(false);
  });
  it("does nothing outside cloud mode", async () => {
    const f = vi.fn();
    expect(await triggerCloudWorker({}, "build", f as never)).toEqual({ ok: false, reason: "cloud worker is not set up" });
    expect(f).not.toHaveBeenCalled();
  });
});

describe("claimableTypes", () => {
  const all = [...CLOUD_JOB_TYPES];
  it("drops writing jobs without a backend and analyze without Whisper", () => {
    const t = claimableTypes(all, { llmReady: false, whisperReady: false });
    for (const x of ["write_script", "write_story", "extract_story", "analyze"]) expect(t).not.toContain(x);
    expect(t).toContain("build");
  });
  it("keeps them when the runner can do them", () => {
    expect(claimableTypes(all, { llmReady: true, whisperReady: true })).toEqual(all);
  });
});
