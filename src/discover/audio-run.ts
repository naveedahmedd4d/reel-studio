import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { dataDir } from "../analyze/run";
import * as t from "../db/schema";
import type { Db } from "../jobs/queue";
import type { JobContext } from "../worker/handlers";
import { AUDIO_DIR, audioArgs, audioBase, isDownloadableUrl, type AudioFormat } from "./audio";
import { runYtdlp } from "./providers";

/** Can ffmpeg be started? Decides between MP3 (needs it) and the original M4A audio (does not). */
export function ffmpegAvailable(): Promise<boolean> {
  return new Promise((resolve) => {
    const c = spawn("ffmpeg", ["-version"], { stdio: "ignore" });
    c.on("error", () => resolve(false));
    c.on("close", (code) => resolve(code === 0));
  });
}

/**
 * download_audio: save just the voice of a feed video (a bayan, a talk, any video) as an MP3 in <DATA_DIR>/audio.
 * The same video always saves to the same file name. The picture is never downloaded.
 */
export async function downloadAudio({ job, log, progress }: JobContext, db: Db): Promise<void> {
  const { candidateId } = job.payload as { candidateId: number };
  const [cand] = await db.select().from(t.candidates).where(eq(t.candidates.id, candidateId));
  if (!cand) throw new Error("video not found in the feed");
  if (!isDownloadableUrl(cand.url)) throw new Error("this item has no web link to download from");

  const outDir = path.join(dataDir(), AUDIO_DIR);
  mkdirSync(outDir, { recursive: true });
  const base = audioBase(cand.platform, cand.platformVideoId);
  const format: AudioFormat = (await ffmpegAvailable()) ? "mp3" : "m4a";
  await log(`saving the voice of: ${cand.title ?? cand.url} (${format.toUpperCase()}${format === "m4a" ? ", ffmpeg not found" : ""})`);
  if (cand.durationSec && cand.durationSec > 3 * 3600) await log(`this is long (${(cand.durationSec / 3600).toFixed(1)} hours); it may take a while`);

  await runYtdlp(audioArgs(cand.url, outDir, base, format), 90 * 60_000);
  await progress(0.95);

  const file = readdirSync(outDir).find((f) => f.startsWith(`${base}.`) && /\.(mp3|m4a)$/i.test(f));
  if (!file) throw new Error("the download finished but no audio file was written");
  const mb = statSync(path.join(outDir, file)).size / 1e6;
  await log(`saved ${AUDIO_DIR}/${file} (${mb.toFixed(1)} MB)`);
}
