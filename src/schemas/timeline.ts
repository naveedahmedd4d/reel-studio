import { z } from "zod";
import { audioSource, lineLanguage, seconds } from "./common";

export const MAX_SPEED = 1.3;

/**
 * `clip` pieces play `clipSlot` from srcStart to srcEnd at `speed`, starting at `at` on the output timeline.
 * `silent` pieces hold one frame of `clipSlot` with no sound: srcEnd - srcStart is how long they last.
 */
export const piece = z
  .object({
    id: z.string().min(1),
    kind: z.enum(["clip", "silent"]),
    clipSlot: z.string().regex(/^G\d+$/).optional(),
    srcStart: seconds,
    srcEnd: seconds,
    at: seconds,
    speed: z.number().min(0.5).max(MAX_SPEED).default(1),
  })
  .refine((p) => p.srcEnd > p.srcStart, "srcEnd must be after srcStart")
  .refine((p) => p.kind !== "clip" || !!p.clipSlot, "clip pieces need a clipSlot");

export const caption = z
  .object({ start: seconds, end: seconds, text: z.string().min(1), language: lineLanguage.optional() })
  .refine((c) => c.end > c.start, "caption end must be after start");

/** Per-slot alignment result, kept with the timeline so the UI can show what needs a nudge. */
export const alignReportEntry = z.object({
  slot: z.string(),
  beatId: z.string().optional(),
  slotStart: seconds.optional(),
  placedSpeechStart: seconds.optional(),
  offsetMs: z.number().optional(),
  speed: z.number().optional(),
  overrunSec: z.number().optional(),
  /** Seconds of the clip's own footage played after the last word, instead of a frozen frame. */
  extraFootageSec: z.number().optional(),
  warnings: z.array(z.string()),
});

export const timelineSchema = z.object({
  schema: z.literal(1),
  lang: lineLanguage,
  durationSec: seconds,
  audioSource,
  pieces: z.array(piece),
  captions: z.array(caption),
  report: z.array(alignReportEntry).optional(),
});

export type Timeline = z.infer<typeof timelineSchema>;
