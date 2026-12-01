import { readFileSync } from "node:fs";
import path from "node:path";
import { LocalFiles } from "../files";
import { dataDir } from "../analyze/run";
import { getReelBySlug, latestJson } from "../db/queries";
import * as t from "../db/schema";
import type { Db } from "../jobs/queue";
import { llm } from "../llm";
import { clipSecondsFromSite } from "../lib/clip-site";
import { loadClipSite } from "../lib/clip-site-store";
import { narratorWordLimit } from "../narration/lines";
import { scriptSchema, type VideoFormat } from "../schemas";
import { scriptForCast } from "../script/cast";
import { enforceOriginality } from "../script/originality";
import { saveScript } from "../script/save";
import { readTranscript } from "../transcript/store";
import { MAX_TRANSCRIPT_CHARS, clipTranscript } from "../voice/script";
import type { JobContext } from "../worker/handlers";
import { buildOutlinePrompt, outlineSchema } from "./outline";
import { buildStoryScriptPrompt, type ChangeLevel } from "./prompt";
import { readOutline, saveOutline } from "./store";

/** Overlap with the source above which a line is rewritten. Stricter than the video flow, because here the model has seen the story. */
const STORY_THRESHOLD = 0.15;

/**
 * extract_story: read the reel's story text and keep only what happens and how it feels (an outline, no sentences).
 * This is the only step that sees the source wording; the script writer later sees the outline alone.
 */
export async function extractStory({ job, log }: JobContext, db: Db): Promise<void> {
  const { reelSlug } = job.payload as { reelSlug: string };
  await getReelBySlug(db, reelSlug);
  const files = new LocalFiles(dataDir());
  const { text } = await readTranscript(files, reelSlug);
  if (!text) throw new Error("add the story text first: paste it, upload it, or get it from a YouTube link");
  const clipped = clipTranscript(text);
  if (clipped.truncated) await log(`the text is long: only the first ${MAX_TRANSCRIPT_CHARS} characters are used`);
  await log("reading the story");
  const outline = await llm({ task: "extract_story", prompt: buildOutlinePrompt(clipped.text, { truncated: clipped.truncated }), schema: outlineSchema });
  await saveOutline(files, reelSlug, outline);
  await log(`outline saved: "${outline.title}", ${outline.beats.length} beats, ${outline.roles.length} roles`);
}

/**
 * write_story: write an original script from the outline for your characters, then check every line against the source text
 * and rewrite the ones that are too close. The result is saved as the reel's next script version.
 */
export async function writeStory({ job, log, progress }: JobContext, db: Db): Promise<void> {
  const { reelSlug, characters, changeLevel, lineCount, format, narrator } = job.payload as { reelSlug: string; characters?: string[]; changeLevel?: ChangeLevel; lineCount?: number; format?: VideoFormat; narrator?: boolean };
  const reel = await getReelBySlug(db, reelSlug);
  const files = new LocalFiles(dataDir());
  const outline = await readOutline(files, reelSlug);
  if (!outline) throw new Error("make the story outline first");
  const book = JSON.parse(readFileSync(path.join(dataDir(), "characters.json"), "utf8")) as Record<string, { pronoun?: string }>;
  const chars = characters ?? Object.keys(book);
  const pronouns = Object.fromEntries(chars.flatMap((c) => (book[c]?.pronoun ? [[c, book[c]!.pronoun!]] : [])));
  // The picture shape: what you chose now, else what the reel already had, else the default (9:16).
  const before = scriptSchema.safeParse(await latestJson(db, t.scripts, reel.id));
  const shape: VideoFormat | undefined = format ?? (before.success ? before.data.format : undefined);
  const clipSeconds = clipSecondsFromSite(await loadClipSite(files));
  const prompt = buildStoryScriptPrompt({ outline, characters: chars, pronouns, ...(shape ? { format: shape } : {}), ...(narrator ? { narrator } : {}), clipSeconds, language: reel.language as "ur" | "en" | "mixed", changeLevel: changeLevel ?? "medium", lineCount: lineCount ?? 10 });
  // A narrator line has to fit the clip it is spoken over. The prompt asks for the limit; the check allows a few words more.
  const schema = scriptForCast(narrator ? [...chars, "narrator"] : chars, narrator ? { maxNarratorWords: narratorWordLimit(clipSeconds) + 5 } : {});

  await log(`writing ${lineCount ?? 10} lines (${changeLevel ?? "medium"} change)`);
  const first = await llm({ task: "write_story", prompt, schema });
  await progress(0.6);
  const { script } = await enforceOriginality({
    first, original: (await readTranscript(files, reelSlug)).text, log, threshold: STORY_THRESHOLD, maxRewrites: 2,
    regenerate: (ids) => llm({ task: "write_story", schema, prompt: `${prompt}\n\nYour earlier draft stayed too close to the source in lines ${ids.join(", ")}. Rewrite the whole script with completely different wording and details for those lines.` }),
  });
  const version = await saveScript(db, reel.id, shape ? { ...script, format: shape } : script);
  await log(`script v${version} saved: ${script.lines.length} lines, ${script.clips.length} clips`);
}
