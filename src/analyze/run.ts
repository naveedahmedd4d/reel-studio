import { spawn } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { getReelBySlug, nextVersion } from "../db/queries";
import * as t from "../db/schema";
import type { JobContext } from "../worker/handlers";
import type { Db } from "../jobs/queue";
import { chunksFromSilenceLog, chunksToBeats, silenceArgs } from "./beats";

export const dataDir = (): string => {
  const d = process.env.DATA_DIR;
  if (!d) throw new Error("DATA_DIR is not set");
  return d;
};

/** Run ffmpeg and return its stderr (where it prints durations and silencedetect output). */
export function ffmpeg(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const c = spawn("ffmpeg", ["-hide_banner", "-nostats", ...args]);
    let err = "";
    c.stderr.on("data", (d) => (err += d));
    c.on("error", reject);
    c.on("close", () => resolve(err));
  });
}

export async function durationOf(file: string): Promise<number> {
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(await ffmpeg(["-i", file]));
  if (!m) throw new Error(`cannot read duration of ${file}`);
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/** analyze: beat sheet (timings and word budgets only) and a contact sheet for the script writer. */
export async function analyze({ job, log, progress }: JobContext, db: Db): Promise<void> {
  const { reelSlug } = job.payload as { reelSlug: string };
  const reel = await getReelBySlug(db, reelSlug);
  if (!reel.originalKey) throw new Error(`reel '${reelSlug}' has no original video (original_key is empty)`);
  const original = path.join(dataDir(), reel.originalKey);
  statSync(original);
  await db.update(t.reels).set({ state: "analyzing", updatedAt: sql`now()` }).where(eq(t.reels.id, reel.id));

  const total = await durationOf(original);
  await log(`duration ${total.toFixed(1)}s`);
  const chunks = chunksFromSilenceLog(await ffmpeg(["-i", original, ...silenceArgs()]), total);
  await log(`found ${chunks.length} speech chunk(s)`);
  await progress(0.4);

  const wps = Number(process.env.WORDS_PER_SEC ?? 2.6);
  const beats = chunksToBeats(chunks, { durationSec: total, language: reel.language as "ur" | "en" | "mixed", wordsPerSec: wps });
  const version = await nextVersion(db, t.beats, reel.id);
  await db.insert(t.beats).values({ reelId: reel.id, version, json: beats });

  const outDir = path.join(dataDir(), "projects", reelSlug, "analysis");
  mkdirSync(outDir, { recursive: true });
  const sheet = path.join(outDir, "contact.jpg");
  await ffmpeg(["-y", "-i", original, "-vf", `fps=${(12 / Math.max(total, 1)).toFixed(4)},scale=270:-2,tile=4x3`, "-frames:v", "1", "-q:v", "4", sheet]);
  const key = `projects/${reelSlug}/analysis/contact.jpg`;
  await db.insert(t.files).values({ reelId: reel.id, kind: "frames", key, bytes: statSync(sheet).size })
    .onConflictDoUpdate({ target: t.files.key, set: { bytes: statSync(sheet).size, reelId: reel.id } });
  await log(`beats v${version} saved, contact sheet written`);
}
