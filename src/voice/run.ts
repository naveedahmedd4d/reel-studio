import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { dataDir, durationOf, transcribe, whisperEnabled } from "../analyze/run";
import { parseTranscript, transcriptText } from "../analyze/transcript";
import { savedAudioKey } from "../discover/audio";
import * as t from "../db/schema";
import { enqueue, type Db } from "../jobs/queue";
import { llm } from "../llm";
import { slugify } from "../lib/security";
import type { JobContext } from "../worker/handlers";
import { MAX_TRANSCRIPT_CHARS, buildBrief, buildVoiceScriptPrompt, clipTranscript, reelBeats, renderScriptText, voiceKeys, voiceScriptSchema } from "./script";

async function candidateOf(db: Db, id: number) {
  const [c] = await db.select().from(t.candidates).where(eq(t.candidates.id, id));
  if (!c) throw new Error("video not found in the feed");
  return c;
}

/**
 * voice_script: read the saved voice with whisper, then have the model write a clean script
 * (title, summary, key points, readable text). Saves the transcript and the script next to the voice.
 */
export async function voiceScript({ job, log, progress }: JobContext, db: Db): Promise<void> {
  const { candidateId } = job.payload as { candidateId: number };
  const cand = await candidateOf(db, candidateId);
  const audio = savedAudioKey(dataDir(), cand.platform, cand.platformVideoId);
  if (!audio) throw new Error("save the voice first (Download voice), then write the script");
  if (!whisperEnabled()) throw new Error("whisper is not installed (see 'Whisper' in the README), so the voice cannot be read");
  const keys = voiceKeys(cand.platform, cand.platformVideoId);
  const abs = (k: string) => path.join(dataDir(), k);
  mkdirSync(path.dirname(abs(keys.scriptText)), { recursive: true });

  const minutes = (await durationOf(abs(audio))) / 60;
  await log(`reading ${minutes.toFixed(0)} min of speech with whisper (about as long as it lasts, or a bit less)`);
  await transcribe(abs(audio), abs(keys.transcriptJson), Math.min(240, Math.max(15, Math.ceil(minutes * 1.5) + 10)));
  const transcript = parseTranscript(JSON.parse(readFileSync(abs(keys.transcriptJson), "utf8")));
  const text = transcriptText(transcript);
  if (!text.trim()) throw new Error("whisper found no speech in this audio");
  writeFileSync(abs(keys.transcriptText), `${text}\n`);
  await log(`language ${transcript.language}, ${transcript.segments.length} segments, ${text.length} characters`);
  await progress(0.7);

  const clipped = clipTranscript(text);
  if (clipped.truncated) await log(`the transcript is long: only the first ${MAX_TRANSCRIPT_CHARS} characters go to the script writer`);
  const script = await llm({ task: "voice_script", prompt: buildVoiceScriptPrompt(clipped.text, clipped.truncated), schema: voiceScriptSchema });
  writeFileSync(abs(keys.scriptJson), JSON.stringify(script, null, 2));
  writeFileSync(abs(keys.scriptText), renderScriptText(script));
  await log(`script saved: "${script.title}", ${script.keyPoints.length} key points`);
}

/**
 * voice_reel: turn a talk's script into a short reel. Creates a reel with a timing blueprint and the talk's message
 * as a brief, then queues write_script so the characters say it in their own words.
 */
export async function voiceReel({ job, log }: JobContext, db: Db): Promise<void> {
  const { candidateId } = job.payload as { candidateId: number };
  const cand = await candidateOf(db, candidateId);
  const keys = voiceKeys(cand.platform, cand.platformVideoId);
  const file = path.join(dataDir(), keys.scriptJson);
  if (!existsSync(file)) throw new Error("write the script first (Write script), then make the reel");
  const script = voiceScriptSchema.parse(JSON.parse(readFileSync(file, "utf8")));

  // An Urdu title has no letters a slug can keep, so name the reel after the video instead.
  const fromTitle = slugify(script.title);
  const base = fromTitle === "reel" ? slugify(`talk-${cand.platformVideoId}`) : fromTitle;
  let slug = base;
  for (let i = 2; (await db.select({ id: t.reels.id }).from(t.reels).where(eq(t.reels.slug, slug))).length > 0; i++) slug = `${base}-${i}`;
  const beats = reelBeats(script.language);
  const [reel] = await db.insert(t.reels).values({ slug, title: script.title, candidateId: cand.id, language: script.language, audioSource: "tts", state: "analyzed" }).returning({ id: t.reels.id });
  await db.insert(t.beats).values({ reelId: reel!.id, version: 1, json: beats });
  const dir = path.join(dataDir(), "projects", slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "brief.txt"), buildBrief(script));
  await db.update(t.candidates).set({ status: "selected" }).where(eq(t.candidates.id, cand.id));
  await enqueue(db, "write_script", { reelSlug: slug }, reel!.id);
  await log(`created reel '${slug}' from the talk, script writing queued`);
}
