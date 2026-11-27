import { z } from "zod";
import { beatsSchema, type Beats } from "../schemas";

export const transcriptSchema = z.object({
  language: z.string(),
  detected_language: z.string().optional(),
  language_probability: z.number(),
  duration: z.number().min(0),
  model: z.string(),
  segments: z.array(
    z.object({ start: z.number().min(0), end: z.number().min(0), text: z.string() }).refine((s) => s.end > s.start, "end must be after start"),
  ),
});
export type Transcript = z.infer<typeof transcriptSchema>;

export const parseTranscript = (raw: unknown): Transcript => transcriptSchema.parse(raw);

const ARABIC = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/gu;
const LATIN = /[A-Za-z]/g;

/**
 * Urdu or English by writing script. Roman Urdu is written in Latin letters, so it reads as English here:
 * this is a heuristic, and the transcript is editable before scripting.
 */
export function segmentLanguage(text: string): "ur" | "en" | null {
  const ar = (text.match(ARABIC) ?? []).length;
  const la = (text.match(LATIN) ?? []).length;
  if (ar + la === 0) return null;
  return ar >= la ? "ur" : "en";
}

/** Whole-reel language from per-segment languages. A minority under 20% does not make a reel "mixed". */
export function reelLanguage(langs: ("ur" | "en" | null)[], fallback: "ur" | "en" | "mixed" = "ur"): "ur" | "en" | "mixed" {
  const known = langs.filter((l): l is "ur" | "en" => l !== null);
  if (!known.length) return fallback;
  const ur = known.filter((l) => l === "ur").length / known.length;
  if (ur >= 0.8) return "ur";
  if (ur <= 0.2) return "en";
  return "mixed";
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Whisper segments -> beat sheet: timings, language and word budgets, never the wording. */
export function transcriptToBeats(t: Transcript, wordsPerSec: number): Beats {
  const spoken = t.segments.filter((s) => s.text.trim());
  let cursor = 0;
  const beats = spoken.flatMap((s, i) => {
    const start = Math.max(s.start, cursor);
    if (s.end <= start) return [];
    cursor = s.end;
    const language = segmentLanguage(s.text);
    return [{
      id: `b${i + 1}`,
      start: round(start),
      end: round(s.end),
      kind: "speech" as const,
      ...(language ? { language } : {}),
      wordBudget: Math.max(1, Math.round((s.end - start) * wordsPerSec)),
    }];
  });
  const language = reelLanguage(spoken.map((s) => segmentLanguage(s.text)), t.language === "en" ? "en" : "ur");
  return beatsSchema.parse({ schema: 1, durationSec: t.duration, language, beats });
}

/** Plain transcript, one segment per line. Used by the copy check, never sent to the script writer. */
export const transcriptText = (t: Transcript): string =>
  t.segments.map((s) => s.text.trim()).filter(Boolean).join("\n");
