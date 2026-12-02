import type { JobType } from "../jobs/logic";

/**
 * Cloud worker (GitHub Actions): the site starts a workflow run when a job is queued, the run claims jobs until the queue
 * is empty, then ends. Nothing runs on your own computer. Needs CLOUD_WORKER_REPO ("owner/name") and CLOUD_WORKER_TOKEN
 * (a GitHub fine-grained token for that repo with "Actions: read and write").
 */
export const CLOUD_JOB_TYPES: readonly JobType[] = ["noop", "analyze", "write_script", "extract_story", "write_story", "narrate", "ingest_clips", "align", "build", "preview", "viral_run"];

/** Jobs that call a language model. The runner has no Claude CLI, so these need the gateway (or an API key). */
export const LLM_JOB_TYPES: readonly JobType[] = ["write_script", "extract_story", "write_story"];

type Env = Record<string, string | undefined>;
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const REPO_SKIP = new Set([".", ".."]);

export function cloudMode(env: Env): boolean {
  const repo = (env.CLOUD_WORKER_REPO ?? "").trim();
  return REPO_RE.test(repo) && !repo.split("/").some((p) => REPO_SKIP.has(p)) && (env.CLOUD_WORKER_TOKEN ?? "").trim().length > 0;
}

/** Why a job cannot run in the cloud, or null when it can (always null outside cloud mode). */
export function cloudBlocker(type: string, ctx: { cloud: boolean; gatewayReady: boolean }): string | null {
  if (!ctx.cloud) return null;
  if (!(CLOUD_JOB_TYPES as readonly string[]).includes(type)) {
    if (type === "fetch_transcript") return "Getting captions from YouTube only works on your Mac (YouTube blocks cloud servers). Paste the story text instead.";
    return "This step reads or downloads videos from YouTube, Instagram or TikTok, which block cloud servers, so it only works when the worker runs on your Mac. In the cloud, upload the video yourself with New reel.";
  }
  if ((LLM_JOB_TYPES as readonly string[]).includes(type) && !ctx.gatewayReady) {
    return "Turn on the Claude LLM gateway in Settings first (add its endpoint and key and tick \"use the gateway first\"). The cloud worker has no Claude on this computer to write with.";
  }
  return null;
}

export function buildDispatch(env: Env, type: string): { url: string; init: RequestInit } | null {
  if (!cloudMode(env)) return null;
  const repo = (env.CLOUD_WORKER_REPO ?? "").trim();
  const ref = (env.CLOUD_WORKER_REF ?? "").trim() || "main";
  return {
    url: `https://api.github.com/repos/${repo}/actions/workflows/worker.yml/dispatches`,
    init: {
      method: "POST",
      headers: {
        authorization: `Bearer ${(env.CLOUD_WORKER_TOKEN ?? "").trim()}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "content-type": "application/json",
        "user-agent": "reel-studio",
      },
      // Workflow inputs travel as strings. job_types is left empty so the runner takes every job it can do (see drain.ts). Whisper is slow to install, so only an analyze job asks for it.
      body: JSON.stringify({ ref, inputs: { max_jobs: "10", use_storage: "true", with_whisper: type === "analyze" ? "true" : "false" } }),
    },
  };
}

/** Start a cloud worker run. Never throws: a queued job is still saved, and the reason is returned for the log. */
export async function triggerCloudWorker(env: Env, type: string, f: typeof fetch = fetch): Promise<{ ok: boolean; reason?: string }> {
  const d = buildDispatch(env, type);
  if (!d) return { ok: false, reason: "cloud worker is not set up" };
  try {
    const res = await f(d.url, d.init);
    if (res.status === 204) return { ok: true };
    const why = res.status === 401 || res.status === 403 ? "check CLOUD_WORKER_TOKEN (it needs Actions: read and write on the repo)" : res.status === 404 ? "check CLOUD_WORKER_REPO and that worker.yml is on that branch" : "unexpected answer";
    return { ok: false, reason: `GitHub answered ${res.status}: ${why}` };
  } catch {
    return { ok: false, reason: "could not reach GitHub" };
  }
}

/** The job types this runner may claim: writing jobs need a model, analyze needs Whisper. */
export function claimableTypes(types: readonly string[], runner: { llmReady: boolean; whisperReady: boolean }): string[] {
  return types.filter((t) => (runner.llmReady || !(LLM_JOB_TYPES as readonly string[]).includes(t)) && (runner.whisperReady || t !== "analyze"));
}
