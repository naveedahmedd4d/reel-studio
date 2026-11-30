import { spawn } from "node:child_process";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { and, desc, eq, sql } from "drizzle-orm";
import { dataDir } from "../analyze/run";
import { getReelBySlug } from "../db/queries";
import * as t from "../db/schema";
import type { Db } from "../jobs/queue";
import { safeResolve } from "../lib/security";
import { timelineSchema, type Timeline } from "../schemas";
import type { JobContext } from "../worker/handlers";
import { buildGraph, captionsToSrt, type Quality } from "./graph";

const ENCODE: Record<Quality, string[]> = {
  final: ["-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"],
  preview: ["-c:v", "libx264", "-preset", "ultrafast", "-crf", "30", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart"],
};

/** Run ffmpeg and report progress (0 to 1) from its `-progress` stream. */
function encode(args: string[], cwd: string, durationSec: number, onProgress: (f: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const c = spawn("ffmpeg", ["-y", "-hide_banner", "-v", "error", "-nostats", "-progress", "pipe:1", ...args], { cwd });
    let err = "";
    let last = 0;
    c.stdout.on("data", (d: Buffer) => {
      for (const m of d.toString().matchAll(/out_time_us=(\d+)/g)) {
        const f = Math.min(1, Number(m[1]) / 1e6 / durationSec);
        if (f - last >= 0.05) { last = f; onProgress(f); }
      }
    });
    c.stderr.on("data", (d) => (err += d));
    c.on("error", reject);
    c.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${err.slice(-600)}`))));
  });
}

async function latestTimeline(db: Db, reelId: number, lang: string) {
  const [row] = await db.select().from(t.timelines)
    .where(and(eq(t.timelines.reelId, reelId), eq(t.timelines.lang, lang))).orderBy(desc(t.timelines.version)).limit(1);
  return row ?? null;
}

/** build / preview: render the latest timeline of each requested language to a 9:16 video with gold captions. */
export function makeBuild(quality: Quality) {
  return async function build({ job, log, progress }: JobContext, db: Db): Promise<void> {
    const { reelSlug, lang = "both", music, musicVolume } = job.payload as { reelSlug: string; lang?: "ur" | "en" | "both"; music?: string; musicVolume?: number };
    const reel = await getReelBySlug(db, reelSlug);
    const wanted = lang === "both" ? ["ur", "en"] : [lang];
    const clipRows = await db.select().from(t.clips).where(eq(t.clips.reelId, reel.id));
    const files: Record<string, string> = {};
    for (const c of clipRows) if (c.status === "ready" && c.key) files[c.slot] = path.join(dataDir(), c.key);

    const todo: { lang: string; version: number; timeline: Timeline }[] = [];
    for (const l of wanted) {
      const row = await latestTimeline(db, reel.id, l);
      if (row) todo.push({ lang: l, version: row.version, timeline: timelineSchema.parse(row.json) });
    }
    if (!todo.length) throw new Error(`reel '${reelSlug}' has no timeline for ${wanted.join(" or ")}, run align first`);

    const outDir = path.join(dataDir(), "projects", reelSlug, "renders");
    mkdirSync(outDir, { recursive: true });
    for (const [idx, item] of todo.entries()) {
      const { timeline } = item;
      if (timeline.audioSource !== "clip_voice") {
        throw new Error(`audio source '${timeline.audioSource}' is not supported by build yet (only clip_voice). Use reelgen.py for TTS reels.`);
      }
      const tag = `${item.lang}-v${item.version}`;
      const srtName = `captions-${tag}.srt`;
      writeFileSync(path.join(outDir, srtName), captionsToSrt(timeline.captions));
      const musicFile = music ? safeResolve(dataDir(), music) : undefined;
      if (musicFile && !existsSync(musicFile)) throw new Error(`music file not found: ${music}`);
      const voiceFiles = Object.fromEntries((timeline.voiceovers ?? []).map((v) => [v.key, safeResolve(dataDir(), v.key)]));
      const graph = buildGraph(timeline, files, quality, srtName, musicFile ? { file: musicFile, volume: musicVolume } : undefined, voiceFiles);
      const outName = `${quality}-${tag}.mp4`;
      const args = [
        ...graph.inputs.flatMap((f, i) => { if (!existsSync(f)) throw new Error(`file missing: ${f}`); return i === graph.musicIndex ? ["-stream_loop", "-1", "-i", f] : ["-i", f]; }),
        "-filter_complex", graph.filter, "-map", "[v]", "-map", "[a]", "-t", String(graph.durationSec), ...ENCODE[quality], outName,
      ];
      await log(`rendering ${quality} ${item.lang} (timeline v${item.version}, ${timeline.pieces.length} pieces, ${graph.durationSec.toFixed(1)}s${musicFile ? ", with music" : ""})`);
      await encode(args, outDir, graph.durationSec, (f) => progress((idx + f) / todo.length));

      const key = `projects/${reelSlug}/renders/${outName}`;
      const abs = path.join(outDir, outName);
      const row = { bytes: statSync(abs).size, sha256: createHash("sha256").update(readFileSync(abs)).digest("hex") };
      await db.insert(t.files).values({ reelId: reel.id, kind: quality === "final" ? "final" : "preview", lang: item.lang, key, ...row })
        .onConflictDoUpdate({ target: t.files.key, set: row });
      await log(`wrote ${key} (${(row.bytes / 1e6).toFixed(1)} MB)`);
    }
    if (quality === "final") await db.update(t.reels).set({ state: "built", updatedAt: sql`now()` }).where(eq(t.reels.id, reel.id));
  };
}
