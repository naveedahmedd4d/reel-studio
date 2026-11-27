import { eq, sql } from "drizzle-orm";
import { getReelBySlug, latestJson } from "../db/queries";
import * as t from "../db/schema";
import type { Db } from "../jobs/queue";
import { beatsSchema, scriptSchema, type Beat } from "../schemas";
import type { JobContext } from "../worker/handlers";
import { alignClips, type SlotInput } from "./align";

/** align: fit every clip onto the original's timing and save a timeline (version bumps on each run). */
export async function align({ job, log }: JobContext, db: Db): Promise<void> {
  const { reelSlug } = job.payload as { reelSlug: string };
  const reel = await getReelBySlug(db, reelSlug);
  const beatsJson = await latestJson(db, t.beats, reel.id);
  const scriptJson = await latestJson(db, t.scripts, reel.id);
  if (!beatsJson || !scriptJson) throw new Error("align needs beats and a script");
  const beats = beatsSchema.parse(beatsJson);
  const script = scriptSchema.parse(scriptJson);
  const clipRows = await db.select().from(t.clips).where(eq(t.clips.reelId, reel.id));

  const speech: Beat[] = beats.beats.filter((b) => b.kind === "speech");
  if (speech.length !== script.clips.length) await log(`warning: ${speech.length} speech beats but ${script.clips.length} clips`);

  const slots: SlotInput[] = script.clips.flatMap((c, i) => {
    const row = clipRows.find((r) => r.slot === c.slot);
    const line = script.lines.find((l) => l.id === c.lineIds[0]);
    const beatId = line?.beatId ?? speech[i]?.id;
    if (!row || row.status !== "ready" || !row.durationSec || !beatId || !line) return [];
    const text = line.text.roman ?? line.text.en ?? line.text.ur ?? "";
    return [{
      slot: c.slot, beatId, clipDuration: row.durationSec, text, language: line.language,
      chunks: (row.speechSegments as [number, number][] | null) ?? [],
    }];
  });

  const lang = script.language === "en" ? "en" : "ur";
  const { timeline, report, frozenSec } = alignClips({ beats: speech, slots, durationSec: beats.durationSec, lang, audioSource: reel.audioSource as "clip_voice" | "tts" | "original" });
  for (const r of report) await log(`${r.slot}: offset ${r.offsetMs ?? "?"} ms, speed ${r.speed ?? "-"}${r.extraFootageSec ? `, +${r.extraFootageSec}s footage` : ""}${r.warnings.length ? `, ${r.warnings.join(", ")}` : ""}`);

  const [prev] = await db.select({ v: t.timelines.version }).from(t.timelines)
    .where(eq(t.timelines.reelId, reel.id)).orderBy(sql`version desc`).limit(1);
  await db.insert(t.timelines).values({ reelId: reel.id, lang, version: (prev?.v ?? 0) + 1, json: timeline });
  await log(`picture frozen for ${frozenSec.toFixed(1)}s of ${beats.durationSec.toFixed(1)}s`);
  await log(`timeline saved (${timeline.pieces.length} pieces, ${timeline.captions.length} captions)`);
}
