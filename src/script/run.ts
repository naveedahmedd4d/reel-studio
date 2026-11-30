import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { dataDir } from "../analyze/run";
import { getReelBySlug, latestJson } from "../db/queries";
import * as t from "../db/schema";
import type { Db } from "../jobs/queue";
import { llm } from "../llm";
import { beatsSchema, scriptSchema } from "../schemas";
import type { JobContext } from "../worker/handlers";
import { buildScriptPrompt } from "./prompt";
import { saveScript } from "./save";
import { flagSimilarScript } from "./similarity";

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
  const briefFile = path.join(dataDir(), "projects", reelSlug, "brief.txt");
  const prompt = buildScriptPrompt({ beats, characters: chars, title: reel.title ?? reelSlug, language: reel.language as "ur" | "en" | "mixed", brief: existsSync(briefFile) ? readFileSync(briefFile, "utf8") : undefined });

  await log(`asking the model (${images.length ? "with" : "without"} contact sheet)`);
  let script = await llm({ task: "write_script", prompt, images, schema: scriptSchema });
  await progress(0.7);

  const transcript = path.join(dataDir(), "projects", reelSlug, "transcript.txt");
  if (existsSync(transcript)) {
    const original = readFileSync(transcript, "utf8");
    let flagged = flagSimilarScript(script.lines, original);
    if (flagged.length) {
      await log(`rewriting ${flagged.map((f) => f.id).join(", ")}: too close to the original`);
      script = await llm({
        task: "write_script", images, schema: scriptSchema,
        prompt: `${prompt}\n\nYour earlier draft copied the original too closely in lines ${flagged.map((f) => f.id).join(", ")}. Rewrite the whole script with completely different wording for those lines.`,
      });
      flagged = flagSimilarScript(script.lines, original);
      if (flagged.length) await log(`warning: still similar after rewrite: ${flagged.map((f) => `${f.id} ${(f.overlap * 100).toFixed(0)}%`).join(", ")}`);
    }
  } else {
    await log("no transcript.txt, skipping the copy check");
  }

  const version = await saveScript(db, reel.id, script);
  await log(`script v${version} saved: ${script.lines.length} lines, ${script.clips.length} clips`);
}
