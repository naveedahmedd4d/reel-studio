/** ingest_clips -> align on a temporary reel, then check the result by rendering its audio and
 *  measuring where speech really starts. Uses the office-skit clips. Cleans up after itself. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { chunksFromSilenceLog, silenceArgs } from "../src/analyze/beats";
import { connect } from "../src/db/client";
import { assertNoWorker } from "./lib/no-worker";
import { beats, clips, reels, scripts, timelines } from "../src/db/schema";
import { enqueue } from "../src/jobs/queue";
import { beatsSchema, scriptSchema, timelineSchema } from "../src/schemas";
import { runOnce } from "../src/worker/run";

const SLUG = "smoke-align";
const DATA = process.env.DATA_DIR ?? "";
const TARGETS = [[1.0, 4.5], [6.0, 10.0], [11.5, 15.5]] as const;

async function main() {
  const { db, pool } = connect();
  await assertNoWorker(db);
  const incoming = path.join(DATA, "projects", `${SLUG}-incoming`);
  try {
    mkdirSync(incoming, { recursive: true });
    // Three real clips, given the kinds of names people really use.
    ["G1.mp4", "scene02.mp4", "3.mp4"].forEach((name, i) =>
      copyFileSync(path.join(DATA, "projects/office-skit/clips", `scene0${i + 1}.mp4`), path.join(incoming, name)));

    const [reel] = await db.insert(reels).values({ slug: SLUG, title: "Smoke align", language: "en", audioSource: "clip_voice" }).returning({ id: reels.id });
    const id = reel!.id;
    await db.insert(beats).values({ reelId: id, version: 1, json: beatsSchema.parse({
      schema: 1, durationSec: 17, language: "en",
      beats: TARGETS.map(([start, end], i) => ({ id: `b${i + 1}`, start, end, kind: "speech", wordBudget: 8 })),
    }) });
    await db.insert(scripts).values({ reelId: id, version: 1, json: scriptSchema.parse({
      schema: 1, title: "Smoke", language: "en", characters: ["a"],
      lines: TARGETS.map((_, i) => ({ id: `L${i + 1}`, character: "a", language: "en", text: { en: `line ${i + 1}` }, motion: "", beatId: `b${i + 1}` })),
      clips: TARGETS.map((_, i) => ({ slot: `G${i + 1}`, lineIds: [`L${i + 1}`], references: [] })),
    }) });

    await enqueue(db, "ingest_clips", { reelSlug: SLUG, folder: `projects/${SLUG}-incoming` }, id);
    assert.equal(await runOnce(db, "smoke"), "done");
    const rows = await db.select().from(clips).where(eq(clips.reelId, id));
    assert.equal(rows.filter((r) => r.status === "ready").length, 3, "all three clips matched by name");
    console.log("ok: ingest matched G1.mp4, scene02.mp4 and 3.mp4 to G1, G2, G3");

    assert.equal(await runOnce(db, "smoke"), "done", "ingest queued align and it ran");
    const [tl] = await db.select().from(timelines).where(eq(timelines.reelId, id));
    const timeline = timelineSchema.parse(tl!.json);
    console.log("ok: align saved a timeline:", timeline.report!.map((r) => `${r.slot} offset ${r.offsetMs}ms speed ${r.speed} +${r.extraFootageSec ?? 0}s footage`).join(" | "));

    // Independent check: render the audio from the timeline and measure where speech actually starts.
    const clipPath = (slot: string) => path.join(DATA, rows.find((r) => r.slot === slot)!.key!);
    const clipPieces = timeline.pieces.filter((p) => p.kind === "clip");
    const inputs = clipPieces.flatMap((p) => ["-ss", String(p.srcStart), "-t", String(p.srcEnd - p.srcStart), "-i", clipPath(p.clipSlot!)]);
    const chains = clipPieces.map((p, i) => `[${i}:a]atempo=${p.speed},adelay=${Math.round(p.at * 1000)}:all=1[a${i}]`).join(";");
    const mix = `${chains};${clipPieces.map((_, i) => `[a${i}]`).join("")}amix=inputs=${clipPieces.length}:normalize=0:duration=longest[out]`;
    const wav = path.join(incoming, "render.wav");
    const r = spawnSync("ffmpeg", ["-y", "-v", "error", ...inputs, "-filter_complex", mix, "-map", "[out]", "-ar", "16000", wav]);
    assert.equal(r.status, 0, String(r.stderr));
    const log = spawnSync("ffmpeg", ["-hide_banner", "-i", wav, ...silenceArgs()], { encoding: "utf8" }).stderr;
    const found = chunksFromSilenceLog(log, 17);
    const starts = TARGETS.map(([s]) => found.find(([a, b]) => b > s - 0.3 && a < s + 0.6)?.[0]);
    console.log("   target starts", TARGETS.map((t) => t[0]).join(", "), "| measured", starts.map((s) => s?.toFixed(2)).join(", "));
    starts.forEach((s, i) => assert.ok(s !== undefined && Math.abs(s - TARGETS[i]![0]) < 0.08, `slot ${i + 1} speech starts within 80 ms of the beat`));
    console.log("ok: rendered audio puts every line's first word within 80 ms of its beat");
    console.log("ALL PASS");
  } finally {
    await db.delete(reels).where(eq(reels.slug, SLUG));
    rmSync(incoming, { recursive: true, force: true });
    rmSync(path.join(DATA, "projects", SLUG), { recursive: true, force: true });
    await pool.end();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
