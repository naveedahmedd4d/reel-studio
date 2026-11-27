/** ingest -> align -> preview -> build on a temporary reel using the office-skit clips, then inspect the real output video.
 *  Saves a caption frame to the scratchpad. Cleans up its rows and files. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { chunksFromSilenceLog, silenceArgs } from "../src/analyze/beats";
import { connect } from "../src/db/client";
import { assertNoWorker } from "./lib/no-worker";
import { beats, clips, files, reels, scripts, timelines } from "../src/db/schema";
import { enqueue } from "../src/jobs/queue";
import { beatsSchema, scriptSchema, timelineSchema } from "../src/schemas";
import { runOnce } from "../src/worker/run";

const SLUG = "smoke-build";
const OUT = process.env.SMOKE_OUT ?? "/tmp";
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

    const probe = (f: string) => spawnSync("ffmpeg", ["-hide_banner", "-i", f], { encoding: "utf8" }).stderr;
    const render = (key: string) => path.join(DATA, key);
    const ffprobeOk = (f: string, w: number, h: number) => {
      const info = probe(f);
      assert.match(info, new RegExp(`Video:.*${w}x${h}`), `${f} is ${w}x${h}`);
      assert.match(info, /Audio:/, "has audio");
      const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(info)!;
      return Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]);
    };

    await enqueue(db, "preview", { reelSlug: SLUG, lang: "en" }, id);
    let t0 = Date.now();
    assert.equal(await runOnce(db, "smoke"), "done");
    const prev = (await db.select().from(files).where(eq(files.reelId, id))).find((f) => f.kind === "preview")!;
    const pd = ffprobeOk(render(prev.key), 540, 960);
    assert.ok(Math.abs(pd - 17) < 0.15, `preview length ${pd}`);
    console.log(`ok: preview 540x960, ${pd.toFixed(2)}s, in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

    await enqueue(db, "build", { reelSlug: SLUG, lang: "en" }, id);
    t0 = Date.now();
    assert.equal(await runOnce(db, "smoke"), "done");
    const fin = (await db.select().from(files).where(eq(files.reelId, id))).find((f) => f.kind === "final")!;
    const fd = ffprobeOk(render(fin.key), 1080, 1920);
    assert.ok(Math.abs(fd - 17) < 0.15, `final length ${fd}`);
    console.log(`ok: final 1080x1920, ${fd.toFixed(2)}s, in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

    const wav = path.join(incoming, "final.wav");
    spawnSync("ffmpeg", ["-y", "-v", "error", "-i", render(fin.key), "-vn", "-ar", "16000", "-ac", "1", wav]);
    const found = chunksFromSilenceLog(spawnSync("ffmpeg", ["-hide_banner", "-i", wav, ...silenceArgs()], { encoding: "utf8" }).stderr, 17);
    const starts = TARGETS.map(([s]) => found.find(([a, b]) => b > s - 0.3 && a < s + 0.6)?.[0]);
    console.log("   target starts", TARGETS.map((x) => x[0]).join(", "), "| measured in the final video", starts.map((s) => s?.toFixed(2)).join(", "));
    starts.forEach((s, i) => assert.ok(s !== undefined && Math.abs(s - TARGETS[i]![0]) < 0.1, `slot ${i + 1} within 100 ms in the final video`));
    console.log("ok: speech in the finished video starts within 100 ms of every beat");

    mkdirSync(OUT, { recursive: true });
    for (const [name, at] of [["caption", 2.5], ["nocaption", 0.3]] as const) {
      spawnSync("ffmpeg", ["-y", "-v", "error", "-ss", String(at), "-i", render(fin.key), "-frames:v", "1", path.join(OUT, `smoke-${name}.png`)]);
    }
    assert.ok(existsSync(path.join(OUT, "smoke-caption.png")));
    console.log("saved frames to", OUT);
    console.log("ALL PASS");
  } finally {
    await db.delete(reels).where(eq(reels.slug, SLUG));
    rmSync(incoming, { recursive: true, force: true });
    rmSync(path.join(DATA, "projects", SLUG), { recursive: true, force: true });
    await pool.end();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
