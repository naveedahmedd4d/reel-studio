/** Talking to the Claude LLM gateway (github.com/naveedahmedd4d/claude-llm): start a job, ask how it is going. */

export interface GatewayConfig {
  url: string;
  key: string;
}

export type UrlCheck = { ok: true; url: string } | { ok: false; reason: string };

const PATH_RE = /^\/api\/v1\/run(\/[A-Za-z0-9-]{8,64})?$/;

/**
 * The key and the job text go to this address, so it must be https, a real public host name, and the gateway's run path
 * (`/api/v1/run`, or a key's own `/api/v1/run/<endpoint-uuid>`). Private, loopback and link-local hosts are refused.
 */
export function checkGatewayUrl(raw: string): UrlCheck {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return { ok: false, reason: "that is not a web address" };
  }
  if (u.protocol !== "https:") return { ok: false, reason: "the address must start with https://" };
  if (u.username || u.password) return { ok: false, reason: "the address must not contain a user name or password" };
  if (u.search || u.hash) return { ok: false, reason: "remove everything after the endpoint (no ? or #)" };
  const host = u.hostname.toLowerCase();
  const ipv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  if (host.startsWith("[") || ipv4 || !host.includes(".") || /\.(local|internal|localhost|lan|home)$/.test(host)) {
    return { ok: false, reason: "use the gateway's public host name, not an IP address or a private name" };
  }
  const path = u.pathname.replace(/\/+$/, "");
  if (!PATH_RE.test(path)) return { ok: false, reason: "the address should end with /api/v1/run/<endpoint-uuid> (copy it from the API keys page)" };
  return { ok: true, url: `${u.origin}${path}` };
}

export interface StartedJob { jobId: string }
export type JobState =
  | { status: "RUNNING" }
  | { status: "DONE"; result: unknown }
  | { status: "FAILED"; error: string }
  | { status: "TIMED_OUT" };

/** Why a call failed, in plain words that never include the key. */
export class GatewayError extends Error {
  constructor(message: string, readonly httpStatus: number) {
    super(message);
    this.name = "GatewayError";
  }
}

const headers = (key: string) => ({ authorization: `Bearer ${key}`, "content-type": "application/json" });

export async function startGatewayJob(cfg: GatewayConfig, body: { context: unknown; instructions: string; idempotency_key: string }, f: typeof fetch = fetch): Promise<StartedJob> {
  const res = await f(cfg.url, { method: "POST", headers: headers(cfg.key), body: JSON.stringify(body) });
  if (res.ok) return { jobId: ((await res.json()) as { job_id: string }).job_id };
  const why = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? `status ${res.status}`;
  if (res.status === 401) throw new GatewayError("the gateway rejected the key: check the key, and that the address is that key's own endpoint", 401);
  if (res.status === 429) throw new GatewayError("the gateway's rate limit for this key is reached; try again in a minute", 429);
  if (res.status === 503 || res.status === 502) throw new GatewayError(`the gateway could not start the routine (${why}). Is the routine enabled on claude.ai?`, res.status);
  throw new GatewayError(`the gateway could not start the job: ${why}`, res.status);
}

export async function getGatewayJob(cfg: GatewayConfig, jobId: string, f: typeof fetch = fetch): Promise<JobState> {
  const res = await f(`${cfg.url}/${encodeURIComponent(jobId)}`, { method: "GET", headers: { authorization: `Bearer ${cfg.key}` } });
  if (res.status === 401 || res.status === 404) throw new GatewayError(`the gateway lost track of job ${jobId} (${res.status})`, res.status);
  if (!res.ok) throw new GatewayError(`the gateway answered ${res.status}`, res.status);
  const job = (await res.json()) as { status: string; result?: unknown; error?: string | null };
  if (job.status === "DONE") return { status: "DONE", result: job.result };
  if (job.status === "FAILED") return { status: "FAILED", error: job.error ?? "no reason given" };
  if (job.status === "TIMED_OUT") return { status: "TIMED_OUT" };
  return { status: "RUNNING" };
}

/** The routine is asked for {"text": "..."}; a plain string or other JSON is accepted too. */
export function textOf(result: unknown): string {
  if (typeof result === "string") return result;
  if (result && typeof result === "object" && typeof (result as { text?: unknown }).text === "string") return (result as { text: string }).text;
  return JSON.stringify(result ?? null);
}
