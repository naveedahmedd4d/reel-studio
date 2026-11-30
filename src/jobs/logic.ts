import { z } from "zod";
import { videoFormat } from "../schemas/common";

/** The only job types the worker will ever run. API routes cannot enqueue anything else. */
export const JOB_TYPES = [
  "noop", "fetch_link", "fetch_transcript", "extract_story", "write_story", "narrate", "sync_source", "download_video", "download_audio", "voice_script", "voice_reel", "viral_run", "analyze", "write_script", "ingest_clips", "align", "build", "preview",
] as const;
export type JobType = (typeof JOB_TYPES)[number];

const reelPayload = z.object({ reelSlug: z.string().regex(/^[a-z0-9][a-z0-9-]*$/) });

const musicFields = {
  music: z.string().regex(/^(music\/[^/\\]+|PERSONAL\/music)\.(mp3|m4a|wav|aac)$/i).optional(),
  musicVolume: z.number().min(0.02).max(0.6).optional(),
};

const payloads: Record<JobType, z.ZodType> = {
  noop: z.object({
    message: z.string().optional(),
    sleepMs: z.number().int().min(0).max(60_000).optional(),
    failWith: z.string().optional(),
    quotaRetryInSec: z.number().int().min(1).optional(),
  }),
  sync_source: z.object({ sourceId: z.number().int() }),
  fetch_link: z.object({ url: z.string().url().max(500) }),
  fetch_transcript: reelPayload.extend({ url: z.string().url().max(500) }),
  extract_story: reelPayload,
  narrate: reelPayload,
  write_story: reelPayload.extend({
    characters: z.array(z.string().min(1)).min(1).optional(),
    changeLevel: z.enum(["light", "medium", "heavy"]).default("medium"),
    lineCount: z.number().int().min(4).max(40).default(10),
    format: videoFormat.optional(),
    narrator: z.boolean().optional(),
  }),
  download_video: z.object({ candidateId: z.number().int() }),
  download_audio: z.object({ candidateId: z.number().int() }),
  voice_script: z.object({ candidateId: z.number().int() }),
  voice_reel: z.object({ candidateId: z.number().int() }),
  viral_run: z.object({ platform: z.enum(["instagram", "tiktok"]) }),
  analyze: reelPayload,
  write_script: reelPayload.extend({ characters: z.array(z.string().min(1)).min(1).optional() }),
  ingest_clips: reelPayload.extend({ folder: z.string().min(1).optional() }),
  align: reelPayload,
  build: reelPayload.extend({ lang: z.enum(["ur", "en", "both"]).default("both"), ...musicFields }),
  preview: reelPayload.extend({ lang: z.enum(["ur", "en", "both"]).default("both"), ...musicFields }),
};

export function parseJob(type: string, payload: unknown): { type: JobType; payload: unknown } {
  if (!(JOB_TYPES as readonly string[]).includes(type)) throw new Error(`unknown job type: ${type}`);
  const t = type as JobType;
  return { type: t, payload: payloads[t].parse(payload) };
}

/** Append a line to a rolling log and keep only the last `max` characters. */
export function tailAppend(log: string, line: string, max: number): string {
  const next = `${log}${line}\n`;
  return next.length > max ? next.slice(next.length - max) : next;
}

/** Seconds to wait before retrying: 30s, doubling, capped at 30 minutes. */
export function backoffSeconds(attempt: number): number {
  return Math.min(30 * 2 ** Math.max(0, attempt - 1), 1800);
}

/** Thrown by a handler when the AI backend reports a usage limit. The job waits instead of failing. */
export class QuotaError extends Error {
  constructor(message: string, readonly retryAt: Date) {
    super(message);
    this.name = "QuotaError";
  }
}

export type ErrorClass =
  | { kind: "quota"; retryAt: Date; message: string }
  | { kind: "failure"; message: string };

export function classifyError(e: unknown): ErrorClass {
  if (e instanceof QuotaError) return { kind: "quota", retryAt: e.retryAt, message: e.message };
  return { kind: "failure", message: e instanceof Error ? e.message : String(e) };
}
