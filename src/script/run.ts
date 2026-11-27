import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { dataDir } from "../analyze/run";
import { getReelBySlug, latestJson, nextVersion } from "../db/queries";
import * as t from "../db/schema";
import type { Db } from "../jobs/queue";
import { llm } from "../llm";
import { beatsSchema, scriptSchema, type Script } from "../schemas";
import type { JobContext } from "../worker/handlers";
import { buildScriptPrompt } from "./prompt";
import { flagSimilarLines } from "./similarity";

const lineText = (l: Script["lines"][number]) => l.text.roman ?? l.text.en ?? l.text.ur ?? "";

/** write_script: blueprint -> original dialogue -> validated script, with a copy check against the original transcript. */
export async function writeScript({ job, log, progress }: JobContext, db: Db): Promise<void> {
  const { reelSlug, characters } = job.payload as { reelSlug: string; characters?: string[] };
  const reel = await getReelBySlug(db, reelSlug);
  const beatsJson = await latestJson(db, t.beats, reel.id);
  if (!beatsJson) throw new Error(`reel '${reelSlug}' has no beats yet, run analyze first`);
  const beats = beatsSchema.parse(beatsJson);

  const chars = characters ?? Object.keys(JSON.parse(readFileSync(path.join(dataDir(), "characters.json"), "utf8")));
  const sheet = path.join(dataDir(), "projects", reelSlug, "analysis", "contact.jpg");
  const images = existsSync(sheet) ? [sheet] : [];
  const prompt = buildScriptPrompt({ beats, characters: chars, title: reel.title ?? reelSlug, language: reel.language as "ur" | "en" | "mixed" });

  await log(`asking the model (${images.length ? "with" : "without"} contact sheet)`);
  let script = await llm({ task: "write_script", prompt, images, schema: scriptSchema });
  await progress(0.7);

  const transcript = path.join(dataDir(), "projects", reelSlug, "transcript.txt");
  if (existsSync(transcript)) {
    const original = readFileSync(transcript, "utf8");
    let flagged = flagSimilarLines(script.lines.map((l) => ({ id: l.id, text: lineText(l) })), original);
    if (flagged.length) {
      await log(`rewriting ${flagged.map((f) => f.id).join(", ")}: too close to the original`);
      script = await llm({
        task: "write_script", images, schema: scriptSchema,
        prompt: `${prompt}\n\nYour earlier draft copied the original too closely in lines ${flagged.map((f) => f.id).join(", ")}. Rewrite the whole script with completely different wording for those lines.`,
      });
      flagged = flagSimilarLines(script.lines.map((l) => ({ id: l.id, text: lineText(l) })), original);
      if (flagged.length) await log(`warning: still similar after rewrite: ${flagged.map((f) => `${f.id} ${(f.overlap * 100).toFixed(0)}%`).join(", ")}`);
    }
  } else {
    await log("no transcript.txt, skipping the copy check");
  }

  const version = await nextVersion(db, t.scripts, reel.id);
  await db.insert(t.scripts).values({ reelId: reel.id, version, json: script });
  for (const c of script.clips) {
    await db.insert(t.clips).values({ reelId: reel.id, slot: c.slot, status: "missing" }).onConflictDoNothing();
  }
  await db.update(t.reels).set({ state: "scripted", updatedAt: sql`now()` }).where(eq(t.reels.id, reel.id));
  await log(`script v${version} saved: ${script.lines.length} lines, ${script.clips.length} clips`);
}
