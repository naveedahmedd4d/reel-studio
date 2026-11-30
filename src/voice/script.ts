import { z } from "zod";
import { beatsSchema, type Beats } from "../schemas";
import { audioBase } from "../discover/audio";

/** What the model returns for a talk: a title, a summary, key points and a clean readable script. */
export const voiceScriptSchema = z.object({
  title: z.string().min(1).max(200),
  language: z.enum(["ur", "en", "mixed"]),
  summary: z.string().min(1),
  keyPoints: z.array(z.string().min(1)).min(1).max(12),
  script: z.string().min(1),
});
export type VoiceScript = z.infer<typeof voiceScriptSchema>;

/** Files kept next to the saved voice, all inside <DATA_DIR>/audio. The .txt ones can be opened from the feed. */
export function voiceKeys(platform: string, videoId: string) {
  const base = `audio/${audioBase(platform, videoId)}`;
  return {
    transcriptJson: `${base}-transcript.json`,
    transcriptText: `${base}-transcript.txt`,
    scriptJson: `${base}-script.json`,
    scriptText: `${base}-script.txt`,
  };
}

/** The model reads at most this many characters of a transcript (about two hours of speech). */
export const MAX_TRANSCRIPT_CHARS = 60_000;

export function clipTranscript(text: string): { text: string; truncated: boolean } {
  return text.length <= MAX_TRANSCRIPT_CHARS ? { text, truncated: false } : { text: text.slice(0, MAX_TRANSCRIPT_CHARS), truncated: true };
}

export function buildVoiceScriptPrompt(transcript: string, truncated: boolean): string {
  return `Below is the automatic transcript of a spoken talk (for example an Islamic lecture, a bayan). It may contain recognition mistakes.
Write a clean script from it. Stay faithful to what the speaker said: fix obvious recognition errors and punctuation, remove filler and repeats, but do not add ideas or claims the speaker did not make.${truncated ? "\nThe transcript was cut off because it is long, so say in the summary that only the first part was used." : ""}

Rules:
- Write in the language the speaker used (Urdu in Urdu script, English in English). Set \`language\` to "ur", "en" or "mixed".
- \`title\`: a short title for the talk.
- \`summary\`: 2 to 4 sentences.
- \`keyPoints\`: the main points, 3 to 10, one sentence each.
- \`script\`: the talk as clean readable paragraphs, separated by blank lines.

Reply with ONLY this JSON, no commentary:
{ "title": "string", "language": "ur", "summary": "string", "keyPoints": ["string"], "script": "string" }

TRANSCRIPT:
${transcript}`;
}

/** The text file the user opens or saves: title, summary, key points, then the script. */
export function renderScriptText(s: VoiceScript): string {
  return `${s.title}\n\nSUMMARY\n${s.summary}\n\nKEY POINTS\n${s.keyPoints.map((p, i) => `${i + 1}. ${p}`).join("\n")}\n\nSCRIPT\n${s.script}\n`;
}

/** A short brief for the reel writer: the message to turn into dialogue, never the talk itself. */
export function buildBrief(s: VoiceScript): string {
  return `${s.title}\n${s.summary}\nMain points:\n${s.keyPoints.slice(0, 5).map((p) => `- ${p}`).join("\n")}`;
}

/** Timing blueprint for a short reel made from a talk: equal speech slots with word budgets. */
export function reelBeats(language: "ur" | "en" | "mixed", { durationSec = 45, slots = 6, wordsPerSec = 2.6 } = {}): Beats {
  const len = durationSec / slots;
  const beats = Array.from({ length: slots }, (_, i) => ({
    id: `b${i + 1}`,
    start: Math.round(i * len * 1000) / 1000,
    end: Math.round((i + 1) * len * 1000) / 1000,
    kind: "speech" as const,
    wordBudget: Math.max(1, Math.round(len * wordsPerSec)),
  }));
  return beatsSchema.parse({ schema: 1, durationSec, language, beats });
}
