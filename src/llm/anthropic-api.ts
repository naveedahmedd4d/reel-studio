import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { QuotaError } from "../jobs/logic";
import type { Backend, CompleteRequest } from "./index";

/** The one call this backend makes, so tests can stand in for the real client. */
interface ApiMessage {
  content: { type: string; text?: string }[];
  stop_reason: string | null;
  stop_details?: { category?: string | null } | null;
}
export interface MessagesClient {
  beta: { messages: { create(body: Record<string, unknown>): Promise<ApiMessage> } };
}

const DEFAULT_MODEL = "claude-opus-5-5";
const MAX_TOKENS = 16_000; // plenty for a script; a non-streaming request stays under the SDK's timeout
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
const EFFORTS = new Set(["low", "medium", "high", "xhigh", "max"]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };
const DEFAULT_WAIT_MS = 3_600_000;

function imageBlock(file: string) {
  const media = IMAGE_TYPES[path.extname(file).toLowerCase()];
  if (!media) throw new Error(`image type not supported by the API backend: ${path.basename(file)} (use png, jpg, webp or gif)`);
  if (statSync(file).size > MAX_IMAGE_BYTES) throw new Error(`image is over 5 MB: ${path.basename(file)}`);
  return { type: "image", source: { type: "base64", media_type: media, data: readFileSync(file).toString("base64") } };
}

/** Keep secrets out of anything shown to the user or written to a log. */
const scrub = (text: string, key: string): string => text.split(key).join("[hidden]").replace(/sk-ant-[A-Za-z0-9_-]+/g, "[hidden]");

/**
 * Uses the Anthropic API with your own key (ANTHROPIC_API_KEY). It works where the Claude CLI cannot run, such as a
 * cloud runner or Vercel. Model: ANTHROPIC_MODEL (default claude-opus-5-5). Optional ANTHROPIC_EFFORT: low to max.
 * Refusal fallbacks are on, so a request the main model declines is retried on the fallback model by the API itself.
 */
export function createAnthropicApiBackend(opts: { env?: Record<string, string | undefined>; client?: MessagesClient } = {}): Backend {
  const env = () => opts.env ?? process.env;
  const key = () => (env().ANTHROPIC_API_KEY ?? "").trim();
  return {
    name: "anthropic-api",
    available: () => key().length > 0,
    async complete(req: CompleteRequest): Promise<string> {
      const images = (req.images ?? []).map(imageBlock); // check every image before spending a request
      const effort = (env().ANTHROPIC_EFFORT ?? "").trim();
      const body = {
        model: (env().ANTHROPIC_MODEL ?? "").trim() || DEFAULT_MODEL,
        max_tokens: MAX_TOKENS,
        betas: [FALLBACK_BETA],
        fallbacks: "default",
        ...(req.system ? { system: req.system } : {}),
        ...(EFFORTS.has(effort) ? { output_config: { effort } } : {}),
        messages: [{ role: "user", content: [...images, { type: "text", text: req.prompt }] }],
      };
      const client = opts.client ?? (new Anthropic({ apiKey: key() }) as unknown as MessagesClient);
      let res: ApiMessage;
      try {
        res = await client.beta.messages.create(body);
      } catch (e) {
        throw mapError(e, key());
      }
      if (res.stop_reason === "refusal") throw new Error(`the model declined this request (${res.stop_details?.category ?? "no category given"})`);
      if (res.stop_reason === "max_tokens") throw new Error("the reply was cut off before it finished; ask for fewer lines");
      const text = res.content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
      if (!text.trim()) throw new Error("the model returned no text");
      return text;
    },
  };
}

function mapError(e: unknown, key: string): unknown {
  if (e instanceof Anthropic.RateLimitError) {
    const seconds = Number(e.headers?.get("retry-after"));
    return new QuotaError("Anthropic API rate limit reached", new Date(Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : DEFAULT_WAIT_MS)));
  }
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
    return new Error("the Anthropic API rejected ANTHROPIC_API_KEY (check the key and that it may use this model)");
  }
  if (e instanceof Anthropic.APIError) return new Error(`Anthropic API error ${e.status ?? ""}: ${scrub(e.message, key).slice(0, 200)}`.trim());
  return e;
}

export const anthropicApi: Backend = createAnthropicApiBackend();
