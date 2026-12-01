import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { chunksFromSilenceLog, silenceArgs } from "../analyze/beats";
import { LocalFiles } from "../files";
import { dataDir, ffmpeg } from "../analyze/run";
import { getReelBySlug, latestJson } from "../db/queries";
import * as t from "../db/schema";
import { enqueue, type Db } from "../jobs/queue";
import { scriptSchema } from "../schemas";
import type { JobContext } from "../worker/handlers";
import { missingNarration } from "../narration/lines";
import { readManifest } from "../narration/manifest";
import { clipWarnings, matchSlot, parseProbe } from "./probe";

const sha256 = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const sceneName = (slot: string) => `scene${slot.slice(1).padStart(2, "0")}.mp4`; // keeps reelgen.py compatible

/**
 * ingest_clips: take the clips you made (a folder), match each file to a slot, check it, measure its speech,
 * and when every slot has a clip, queue `align`.
 */
export async function ingestClips({ job, log }: JobContext, db: Db): Promise<void> {
  const { reelSlug, folder } = job.payload as { reelSlug: string; folder?: string };
  const reel = await getReelBySlug(db, reelSlug);
  const scriptJson = await latestJson(db, t.scripts, reel.id);
  if (!scriptJson) throw new Error(`reel '${reelSlug}' has no script yet`);
  const script = scriptSchema.parse(scriptJson);
  const slots = new Set(script.clips.map((c) => c.slot));

  const clipsDir = path.join(dataDir(), "projects", reelSlug, "clips");
  mkdirSync(clipsDir, { recursive: true });
  const sourceDir = folder ? path.join(dataDir(), folder) : clipsDir;
  if (path.relative(dataDir(), sourceDir).startsWith("..")) throw new Error("folder must be inside DATA_DIR");
  if (!existsSync(sourceDir)) throw new Error(`folder not found: ${folder ?? sourceDir}`);

  const byslot = new Map<string, string[]>();
  for (const f of readdirSync(sourceDir)) {
    if (!/\.(mp4|mov|m4v|webm)$/i.test(f)) continue;
    const slot = matchSlot(f);
    if (!slot) { await log(`skipped ${f}: name does not look like G1, scene01...`); continue; }
    byslot.set(slot, [...(byslot.get(slot) ?? []), f]);
  }

  for (const [slot, names] of byslot) {
    if (!slots.has(slot)) { await log(`skipped ${names.join(", ")}: the script has no ${slot}`); continue; }
    if (names.length > 1) await log(`${slot}: several files match (${names.join(", ")}), using ${names.sort().at(-1)}`);
    const name = names.sort().at(-1)!;
    const src = path.join(sourceDir, name);
    const dest = path.join(clipsDir, sceneName(slot));
    if (path.resolve(src) !== path.resolve(dest)) copyFileSync(src, dest);
    const key = `projects/${reelSlug}/clips/${sceneName(slot)}`;

    const info = await ffmpeg(["-i", dest]);
    let probe;
    try { probe = parseProbe(info); } catch (e) {
      await db.insert(t.clips).values({ reelId: reel.id, slot, status: "missing", warnings: ["unreadable"] })
        .onConflictDoUpdate({ target: [t.clips.reelId, t.clips.slot], set: { status: "missing", warnings: ["unreadable"] } });
      await log(`${slot}: ${name} is not a readable video`);
      continue;
    }
    const chunks = probe.hasAudio ? chunksFromSilenceLog(await ffmpeg(["-i", dest, ...silenceArgs()]), probe.durationSec) : [];
    const warnings = clipWarnings(probe, chunks, script.format);
    const row = { status: "ready", key, durationSec: probe.durationSec, speechSegments: chunks, warnings };
    await db.insert(t.clips).values({ reelId: reel.id, slot, ...row })
      .onConflictDoUpdate({ target: [t.clips.reelId, t.clips.slot], set: row });
    const bytes = statSync(dest).size;
    await db.insert(t.files).values({ reelId: reel.id, kind: "clip", key, bytes, sha256: sha256(dest) })
      .onConflictDoUpdate({ target: t.files.key, set: { bytes, sha256: sha256(dest), reelId: reel.id } });
    await log(`${slot}: ${probe.durationSec.toFixed(1)}s, ${chunks.length} speech chunk(s)${warnings.length ? `, warnings: ${warnings.join(", ")}` : ""}`);
  }

  const rows = await db.select().from(t.clips).where(eq(t.clips.reelId, reel.id));
  const missing = [...slots].filter((s) => rows.find((r) => r.slot === s)?.status !== "ready");
  if (missing.length) {
    await db.update(t.reels).set({ state: "waiting_clips", updatedAt: sql`now()` }).where(eq(t.reels.id, reel.id));
    await log(`still waiting for: ${missing.join(", ")}`);
    return;
  }
  const needVoice = missingNarration(script, await readManifest(new LocalFiles(dataDir()), reelSlug), [...slots]);
  if (needVoice.length) {
    await db.update(t.reels).set({ state: "waiting_clips", updatedAt: sql`now()` }).where(eq(t.reels.id, reel.id));
    await log(`all clips are in, but the narrator's voice is not made yet (${needVoice.join(", ")}): make it, and align runs after`);
    return;
  }
  await db.update(t.reels).set({ state: "aligning", updatedAt: sql`now()` }).where(eq(t.reels.id, reel.id));
  await enqueue(db, "align", { reelSlug }, reel.id);
  await log("all clips are in, align queued");
}
