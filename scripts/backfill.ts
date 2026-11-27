/** Import existing reelgen projects into Neon (idempotent). Usage: npm run backfill [-- --dry-run] */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { config } from "dotenv";
import { sql } from "drizzle-orm";
import { buildTimeline, parseSrt, projectToScript } from "../src/backfill/convert";
import { connect } from "../src/db/client";
import * as t from "../src/db/schema";
import { relativeKey } from "../src/schemas";

config({ path: ".env.local" });
const DATA: string = process.env.DATA_DIR ?? "";
if (!DATA) throw new Error("DATA_DIR is not set");
const dry = process.argv.includes("--dry-run");

const chars = JSON.parse(readFileSync(path.join(DATA, "characters.json"), "utf8")) as Record<string, { image: string }>;

function mediaDuration(file: string): number {
  const err = spawnSync("ffmpeg", ["-hide_banner", "-i", file], { encoding: "utf8" }).stderr;
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(err);
  if (!m) throw new Error(`cannot read duration of ${file}`);
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

const fileInfo = (key: string) => {
  relativeKey.parse(key);
  const abs = path.join(DATA, key);
  return { bytes: statSync(abs).size, sha256: createHash("sha256").update(readFileSync(abs)).digest("hex") };
};

async function main() {
  const { db, pool } = connect();
  const slugs = readdirSync(path.join(DATA, "projects")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
  for (const slug of slugs) {
    const project = JSON.parse(readFileSync(path.join(DATA, "projects", `${slug}.json`), "utf8"));
    const script = projectToScript(project, chars);
    const base = `projects/${slug}`;
    const n = script.lines.length;
    const clipKey = (i: number) => `${base}/clips/scene${String(i).padStart(2, "0")}.mp4`;
    const readySlots = new Set<string>();
    const clipRows = script.clips.map((c, idx) => {
      const key = clipKey(idx + 1);
      const ready = existsSync(path.join(DATA, key));
      if (ready) readySlots.add(c.slot);
      return { slot: c.slot, key: ready ? key : null, status: ready ? "ready" : "missing", durationSec: ready ? mediaDuration(path.join(DATA, key)) : null };
    });

    const timelines = (["en", "ur"] as const).flatMap((lang) => {
      const final = `out/${slug}-${lang}.mp4`;
      const segs = Array.from({ length: n }, (_, i) => `${base}/seg_${lang}_${String(i + 1).padStart(2, "0")}.mp4`);
      const srt = `${base}/captions_${lang}.srt`;
      if (![final, srt, ...segs].every((k) => existsSync(path.join(DATA, k)))) return [];
      const allVoices = segs.every((_, i) => existsSync(path.join(DATA, `${base}/voice_${lang}_${String(i + 1).padStart(2, "0")}.mp3`)));
      return [buildTimeline({
        lang, readySlots,
        segDurations: segs.map((s) => mediaDuration(path.join(DATA, s))),
        cues: parseSrt(readFileSync(path.join(DATA, srt), "utf8")),
        audioSource: allVoices ? "tts" : "clip_voice", // inferred from which files exist
      })];
    });

    const fileKeys: { kind: string; lang: string | null; key: string }[] = [
      ...clipRows.flatMap((c) => (c.key ? [{ kind: "clip", lang: null, key: c.key }] : [])),
      ...(["en", "ur"] as const).flatMap((lang) => {
        const final = `out/${slug}-${lang}.mp4`;
        return existsSync(path.join(DATA, final)) ? [{ kind: "final", lang, key: final }] : [];
      }),
    ];
    console.log(`${slug}: ${n} lines, clips ${readySlots.size}/${n}, timelines [${timelines.map((x) => x.lang)}], files ${fileKeys.length}`);
    if (dry) continue;

    const state = timelines.length ? "built" : readySlots.size === n ? "waiting_clips" : "scripted";
    const [reel] = await db.insert(t.reels).values({
      slug, title: script.title, language: "mixed", state,
      audioSource: timelines[0]?.audioSource ?? "tts",
    }).onConflictDoUpdate({
      target: t.reels.slug,
      set: { title: script.title, state, audioSource: timelines[0]?.audioSource ?? "tts", updatedAt: sql`now()` },
    }).returning({ id: t.reels.id });
    const reelId = reel!.id;

    await db.insert(t.scripts).values({ reelId, version: 1, json: script })
      .onConflictDoUpdate({ target: [t.scripts.reelId, t.scripts.version], set: { json: script } });
    for (const c of clipRows) {
      await db.insert(t.clips).values({ reelId, ...c })
        .onConflictDoUpdate({ target: [t.clips.reelId, t.clips.slot], set: { key: c.key, status: c.status, durationSec: c.durationSec } });
    }
    for (const tl of timelines) {
      await db.insert(t.timelines).values({ reelId, lang: tl.lang, version: 1, json: tl })
        .onConflictDoUpdate({ target: [t.timelines.reelId, t.timelines.lang, t.timelines.version], set: { json: tl } });
    }
    for (const f of fileKeys) {
      const info = fileInfo(f.key);
      await db.insert(t.files).values({ reelId, ...f, ...info })
        .onConflictDoUpdate({ target: t.files.key, set: { ...info, reelId } });
    }
  }
  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
