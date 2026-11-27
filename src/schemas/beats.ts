import { z } from "zod";
import { language, lineLanguage, seconds } from "./common";

export const beat = z
  .object({
    id: z.string().min(1),
    start: seconds,
    end: seconds,
    kind: z.enum(["speech", "action"]),
    speaker: z.string().optional(),
    language: lineLanguage.optional(),
    emotion: z.string().optional(),
    wordBudget: z.number().int().min(0).optional(),
  })
  .refine((b) => b.end > b.start, "end must be after start");

/** Blueprint of the source video: timings and emotions only, never its wording. */
export const beatsSchema = z
  .object({
    schema: z.literal(1),
    durationSec: seconds,
    language,
    beats: z.array(beat),
  })
  .refine(
    (v) => v.beats.every((b, i) => i === 0 || b.start >= v.beats[i - 1]!.end),
    "beats must be in order and must not overlap",
  );

export type Beats = z.infer<typeof beatsSchema>;

export type Beat = z.infer<typeof beat>;
