import type { z } from "zod";
import { QuotaError } from "../jobs/logic";
import { anthropicApi } from "./anthropic-api";
import { claudeCli } from "./claude-cli";
import { openrouter } from "./openrouter";
import { gateway } from "./gateway";
import { getLlmRuntime } from "./runtime";

export interface CompleteRequest {
  system?: string;
  prompt: string;
  /** Absolute paths to local images the model should look at. */
  images?: string[];
}

export interface Backend {
  name: string;
  available(): boolean;
  /** False when this backend cannot look at pictures. The pictures are then left out and the task goes ahead without them. Default: true. */
  acceptsImages?: boolean;
  complete(req: CompleteRequest): Promise<string>;
}

export interface LlmRequest<T> extends CompleteRequest {
  task: string;
  schema: z.ZodType<T>;
  /** Override the backend order (used in tests). */
  backends?: Backend[];
}

/** Which backends each task tries, in order. Claude CLI (your Pro plan) is the default. */
const ORDER: Record<string, string[]> = {
  write_script: ["claude-cli"],
  clean_transcript: ["openrouter", "claude-cli"],
  transliterate: ["openrouter", "claude-cli"],
};
const DEFAULT_ORDER = ["claude-cli"];
/** The steps that write a script or a story. The gateway (when switched on in Settings) goes first for these only: each one costs a routine run. */
const GATEWAY_TASKS = new Set(["write_script", "write_story", "extract_story"]);

const ALL_BACKENDS: Backend[] = [claudeCli, openrouter, anthropicApi, gateway];

/**
 * Backends to try for a task. LLM_BACKENDS (comma list, e.g. "anthropic-api,claude-cli") overrides the built-in order for
 * every task, so one setting moves the whole app between your Claude plan, your own API key, or both.
 */
export function backendsFor(task: string, all: Backend[] = ALL_BACKENDS, env: Record<string, string | undefined> = process.env, runtime = getLlmRuntime()): Backend[] {
  const forced = (env.LLM_BACKENDS ?? "").split(",").map((n) => n.trim()).filter(Boolean);
  if (forced.length) {
    const unknown = forced.filter((n) => !all.some((b) => b.name === n));
    if (unknown.length) throw new Error(`unknown backend ${unknown.join(", ")} in LLM_BACKENDS (known: ${all.map((b) => b.name).sort().join(", ")})`);
    return forced.flatMap((n) => all.filter((b) => b.name === n));
  }
  const order = ORDER[task] ?? DEFAULT_ORDER;
  const names = runtime.gatewayFirst && GATEWAY_TASKS.has(task) ? ["gateway", ...order.filter((n) => n !== "gateway")] : order;
  return names.flatMap((n) => all.filter((b) => b.name === n));
}

/** Pull a JSON value out of model text: plain, fenced, or surrounded by prose. */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1];
  const candidates = [text.trim(), fenced?.trim(), text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)];
  for (const c of candidates) {
    if (!c) continue;
    try {
      return JSON.parse(c);
    } catch {
      /* try the next candidate */
    }
  }
  throw new Error("no JSON found in model output");
}

async function attempt<T>(b: Backend, req: LlmRequest<T>): Promise<T> {
  let prompt = req.prompt;
  let lastError = "";
  for (let i = 0; i < 2; i++) {
    const images = b.acceptsImages === false ? undefined : req.images; // pictures are a help, never a requirement
    const text = await b.complete({ system: req.system, images, prompt });
    try {
      return req.schema.parse(extractJson(text));
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      prompt = `${req.prompt}\n\nYour previous reply did not match the required JSON format:\n${lastError}\nReply again with only the corrected JSON.`;
    }
  }
  throw new Error(`${b.name}: output failed validation twice: ${lastError}`);
}

/** Run a task on the first backend that works. Quota falls through, and surfaces if it is the only reason left. */
export async function llm<T>(req: LlmRequest<T>): Promise<T> {
  const list = (req.backends ?? backendsFor(req.task)).filter((b) => b.available());
  if (!list.length) throw new Error(`no available backend for task '${req.task}'`);
  let quota: QuotaError | null = null;
  let lastError: unknown = null;
  for (const b of list) {
    try {
      return await attempt(b, req);
    } catch (e) {
      if (e instanceof QuotaError) quota = e;
      else lastError = e;
    }
  }
  if (quota && !lastError) throw quota;
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
