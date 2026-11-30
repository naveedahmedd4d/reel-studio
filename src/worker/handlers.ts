import { QuotaError, type JobType } from "../jobs/logic";
import type { ClaimedJob, Db } from "../jobs/queue";
import { analyze } from "../analyze/run";
import { writeScript } from "../script/run";
import { ingestClips } from "../clips/run";
import { align } from "../align/run";
import { makeBuild } from "../build/run";
import { downloadVideo, fetchLink, syncSource } from "../discover/run";
import { downloadAudio } from "../discover/audio-run";
import { voiceReel, voiceScript } from "../voice/run";
import { viralRun } from "../viral/run";
import { fetchTranscript } from "../transcript/run";
import { narrate } from "../narration/run";
import { extractStory, writeStory } from "../story/run";

export interface JobContext {
  job: ClaimedJob;
  log: (line: string) => Promise<void>;
  progress: (fraction: number) => Promise<void>;
}
export type Handler = (ctx: JobContext, db: Db) => Promise<void>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface NoopPayload { message?: string; sleepMs?: number; failWith?: string; quotaRetryInSec?: number }

/** Test job: exercises logging, progress, failure and the quota path without touching anything. */
const noop: Handler = async ({ job, log, progress }) => {
  const p = job.payload as NoopPayload;
  await log(`noop started: ${p.message ?? "(no message)"}`);
  await progress(0.5);
  if (p.sleepMs) await sleep(p.sleepMs);
  if (p.quotaRetryInSec) throw new QuotaError("usage limit reached", new Date(Date.now() + p.quotaRetryInSec * 1000));
  if (p.failWith) throw new Error(p.failWith);
  await log("noop finished");
};

/** Handlers are added as each pipeline step lands. Allowlisted types without one fail clearly. */
export const handlers: Partial<Record<JobType, Handler>> = { noop, analyze, write_script: writeScript, ingest_clips: ingestClips, align, fetch_link: fetchLink, fetch_transcript: fetchTranscript, extract_story: extractStory, narrate, write_story: writeStory, sync_source: syncSource, download_video: downloadVideo, download_audio: downloadAudio, voice_script: voiceScript, voice_reel: voiceReel, viral_run: viralRun, build: makeBuild("final"), preview: makeBuild("preview") };
