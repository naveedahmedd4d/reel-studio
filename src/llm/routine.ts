import { randomUUID } from "node:crypto";
import { QuotaError } from "../jobs/logic";
import type { Backend, CompleteRequest } from "./index";
import { buildFireText, callbackToken } from "./routine-protocol";

/** Where the routine's answer shows up (the database in the app; a stand-in in tests). */
export interface ResultReader {
  get(id: string): Promise<string | null>;
}

interface Opts {
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  results?: ResultReader;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  newId?: () => string;
}

const POLL_MS = 5_000;
const DEFAULT_TIMEOUT_MIN = 20;
const DEFAULT_QUOTA_WAIT_SEC = 900;

/**
 * Runs a task in a Claude Code routine you created (its API trigger). The routine cannot reply to the fire call, so its saved
 * prompt posts the answer to this app (/api/llm/result), and this backend waits for it in the database.
 * Settings: ROUTINE_FIRE_URL, ROUTINE_TOKEN, ROUTINE_CALLBACK_SECRET, ROUTINE_CALLBACK_URL, optional ROUTINE_TIMEOUT_MIN.
 */
export function createRoutineBackend(opts: Opts = {}): Backend {
  const env = () => opts.env ?? process.env;
  const val = (k: string) => (env()[k] ?? "").trim();
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  return {
    name: "routine",
    available: () => ["ROUTINE_FIRE_URL", "ROUTINE_TOKEN", "ROUTINE_CALLBACK_SECRET", "ROUTINE_CALLBACK_URL"].every((k) => val(k).length > 0),
    async complete(req: CompleteRequest): Promise<string> {
      if (req.images?.length) throw new Error("the routine backend cannot look at images (use anthropic-api or claude-cli for this task)");
      const id = (opts.newId ?? randomUUID)();
      const token = callbackToken(val("ROUTINE_CALLBACK_SECRET"), id);
      const text = buildFireText({ id, token, callbackUrl: val("ROUTINE_CALLBACK_URL"), ...(req.system ? { system: req.system } : {}), prompt: req.prompt });

      // One fire only: the API has no idempotency key, so a retry would start a second session.
      const res = await (opts.fetch ?? fetch)(val("ROUTINE_FIRE_URL"), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${val("ROUTINE_TOKEN")}`,
          "anthropic-version": "2023-06-01",
          "anthropic-beta": "experimental-cc-routine-2026-04-01",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text }),
      });
      if (res.status === 429) throw new QuotaError("routine rate limit reached", new Date(now() + (Number(res.headers.get("Retry-After")) || DEFAULT_QUOTA_WAIT_SEC) * 1000));
      if (res.status === 401 || res.status === 403) throw new Error(`the routine refused the request (${res.status}): check ROUTINE_TOKEN and that the routine's API trigger is on`);
      if (!res.ok) throw new Error(`the routine could not be started (${res.status})`);
      const fired = (await res.json().catch(() => ({}))) as { claude_code_session_url?: string; claude_code_session_id?: string };
      const where = fired.claude_code_session_url ?? fired.claude_code_session_id ?? "unknown session";

      const results = opts.results ?? (await dbResults());
      const deadline = now() + (Number(val("ROUTINE_TIMEOUT_MIN")) || DEFAULT_TIMEOUT_MIN) * 60_000;
      while (now() < deadline) {
        const answer = await results.get(id);
        if (answer !== null) return answer;
        await sleep(POLL_MS);
      }
      throw new Error(`the routine did not send an answer in time; open ${where} to see what it did`);
    },
  };
}

async function dbResults(): Promise<ResultReader> {
  const [{ getDb }, { getResult }] = await Promise.all([import("../db/client"), import("./result-store")]);
  return { get: (id) => getResult(getDb().db, id) };
}

export const routine = createRoutineBackend();
