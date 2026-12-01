import { LANG_RULES } from "../script/prompt";
import { narratorWordLimit } from "../narration/lines";
import type { VideoFormat } from "../schemas";
import { formatOutline, type Outline } from "./outline";

export const CHANGE_LEVELS = ["light", "medium", "heavy"] as const;
export type ChangeLevel = (typeof CHANGE_LEVELS)[number];

const LEVEL_RULES: Record<ChangeLevel, string> = {
  light: "Keep the same events in the same order, but change the names, the places and every sentence.",
  medium: "Keep the message and the emotional arc, but move the story to a new setting that suits our characters and change the specific events.",
  heavy: "Keep only the message of the story. Tell a completely different story that delivers it.",
};

export interface StoryPromptInput {
  outline: Outline;
  characters: string[];
  language: "ur" | "en" | "mixed";
  changeLevel: ChangeLevel;
  lineCount: number;
  /** Optional pronoun per character ("He" / "She"), from characters.json, so roles are cast sensibly. */
  pronouns?: Record<string, string>;
  /** The picture shape the video prompts are written for. Default 9:16. */
  format?: VideoFormat;
  /** Add a narrator who speaks over scenes with no one on screen talking. */
  narrator?: boolean;
  /** How long each clip is (seconds), which limits how much a narrator line can say. Default 6. */
  clipSeconds?: number;
}

/**
 * Write an original script from an outline. The model sees the outline only, never the source transcript,
 * so it has no wording to copy. The caller still checks the result against the transcript.
 */
export function buildStoryScriptPrompt(i: StoryPromptInput): string {
  return `You write short reel scripts. Below is the outline of a story: events and feelings only, with no original wording. Write an ORIGINAL script for our own characters that tells it. Do not try to recall or reproduce any existing video or text.

Title: ${i.outline.title}
Our characters: ${i.characters.map((c) => (i.pronouns?.[c] ? `${c} (${i.pronouns[c]!.toLowerCase()})` : c)).join(", ")}

${formatOutline(i.outline)}

How far to change it: ${LEVEL_RULES[i.changeLevel]}

Rules:
- Write about ${i.lineCount} lines in all, one speaker per line, in story order. Use only the characters listed above.
- Keep each character's gender (shown in brackets). Do not give a part that is clearly for a woman to a male character, or the other way round: if the story needs such a person, mention them in someone else's line instead of casting them.
${i.narrator ? `- Include a narrator, the character \`narrator\`, who tells the story between scenes. A narrator line is spoken over the picture while no one on screen speaks: its \`motion\` describes the scene shown, and its video \`prompt\` describes only that scene. Use about a third of the lines for the narrator. Keep every narrator line to at most ${narratorWordLimit(i.clipSeconds ?? 6)} words so it fits a ${i.clipSeconds ?? 6} second clip.\n` : ""}- Write everything in your own new words. Do not reuse phrases from the outline's source.
- ${LANG_RULES[i.language]}
- Keep each line short enough to say in 5 to 10 seconds (about 8 to 25 words).
- For each line add a one-sentence \`motion\` describing what the character does while speaking.
- For each clip add an \`imagePrompt\`: a still picture of the opening frame of that scene, written for an image generator: where it is, who is in it (by name) and what they are doing, the camera angle and the light, as a 3D Pixar-style cartoon. Put no words, captions or logos in the picture.
- Create one clip per line: slot "G1", "G2"... with \`lineIds\` pointing at that line, a \`prompt\` for the video model (${i.format === "16:9" ? "a horizontal 16:9 shot" : "a vertical 9:16 shot"}), and \`references\` ([] if unsure).

Reply with ONLY this JSON, no commentary:
{
  "schema": 1,
  "title": "string",
  "language": "${i.language}",
  "characters": ["..."],
  "lines": [{ "id": "L1", "character": "...", "language": "ur", "text": { "ur": "...", "roman": "...", "en": "..." }, "motion": "..." }],
  "clips": [{ "slot": "G1", "lineIds": ["L1"], "prompt": "...", "imagePrompt": "...", "references": [] }]
}`;
}
