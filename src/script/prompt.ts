import type { Beats } from "../schemas";

export interface PromptInput {
  beats: Beats;
  characters: string[];
  title: string;
  language: "ur" | "en" | "mixed";
  /** A message to turn into dialogue (from a talk). Not the talk's wording. */
  brief?: string;
}

export const LANG_RULES: Record<PromptInput["language"], string> = {
  ur: "Write each line in Urdu script (`ur`) and in Roman Urdu (`roman`), plus a short English version (`en`). Set `language` to \"ur\".",
  en: "Write each line in English (`en`) only. Set `language` to \"en\".",
  mixed: "Choose `ur` or `en` for each line. Urdu lines need `ur` and `roman` (and `en`); English lines need `en`.",
};

/**
 * Blueprint-only prompt: the model sees timings, emotions and word budgets, never the original wording.
 */
export function buildScriptPrompt(i: PromptInput): string {
  const beatLines = i.beats.beats
    .filter((b) => b.kind === "speech")
    .map((b) => `- ${b.id} | ${b.start.toFixed(2)}s to ${b.end.toFixed(2)}s | about ${b.wordBudget ?? "?"} words${b.emotion ? ` | emotion: ${b.emotion}` : ""}`)
    .join("\n");
  return `You write short reel scripts. A viral video gave us only its timing blueprint below. Write ORIGINAL dialogue for our own characters and a new setting. Do not try to reproduce or paraphrase any existing video.

Title: ${i.title}
Total length: ${i.beats.durationSec.toFixed(1)}s
Our characters: ${i.characters.join(", ")}

${i.brief ? `Message to turn into dialogue (the characters should convey this in their own words and a fitting setting, not read it out):\n${i.brief}\n\n` : ""}Speech slots (one dialogue line per slot, in order, staying within the word budget so it fits the slot):
${beatLines}

Rules:
- One line per speech slot, same order. Keep each line within its word budget.
- ${LANG_RULES[i.language]}
- For each line add a one-sentence \`motion\` describing what the character does while speaking.
- Create one clip per line: slot "G1", "G2"... with \`lineIds\` pointing at that line, a \`prompt\` for the video model, and \`references\` ([] if unsure).
- Use only the characters listed above.

Reply with ONLY this JSON, no commentary:
{
  "schema": 1,
  "title": "string",
  "language": "${i.language}",
  "characters": ["..."],
  "lines": [{ "id": "L1", "character": "...", "language": "ur", "text": { "ur": "...", "roman": "...", "en": "..." }, "motion": "...", "beatId": "b1" }],
  "clips": [{ "slot": "G1", "lineIds": ["L1"], "prompt": "...", "references": [] }]
}`;
}
