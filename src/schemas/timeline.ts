import { z } from "zod";
import { audioSource, lineLanguage, seconds } from "./common";

export const MAX_SPEED = 1.3;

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

export const timelineSchema = z.object({
  schema: z.literal(1),
  lang: lineLanguage,
  durationSec: seconds,
  audioSource,
  pieces: z.array(piece),
  captions: z.array(caption),
});

export type Timeline = z.infer<typeof timelineSchema>;
