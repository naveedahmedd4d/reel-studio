import { z } from "zod";
import { language, lineLanguage, relativeKey, videoFormat } from "./common";

const text = z
  .object({ en: z.string().min(1), ur: z.string().min(1), roman: z.string().min(1) })
  .partial()
  .refine((t) => Object.values(t).some(Boolean), "at least one text variant is required");

export const line = z.object({
  id: z.string().min(1),
  character: z.string().min(1),
  language: lineLanguage,
  text,
  motion: z.string().default(""),
  beatId: z.string().optional(),
});

export const clip = z.object({
  slot: z.string().regex(/^G\d+$/, "slot looks like G1, G2..."),
  lineIds: z.array(z.string()).min(1),
  prompt: z.string().optional(),
  /** What to give an image tool for this scene's opening picture. */
  imagePrompt: z.string().max(800).optional(),
  references: z.array(z.object({ character: z.string(), image: relativeKey })),
});

export const scriptSchema = z
  .object({
    schema: z.literal(1),
    title: z.string().min(1),
    language,
    /** Picture shape. Missing means 9:16. */
    format: videoFormat.optional(),
    characters: z.array(z.string().min(1)).min(1),
    lines: z.array(line).min(1),
    clips: z.array(clip),
  })
  .superRefine((s, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: "custom", message });
    const lineIds = new Set(s.lines.map((l) => l.id));
    if (lineIds.size !== s.lines.length) fail("duplicate line id");
    if (new Set(s.clips.map((c) => c.slot)).size !== s.clips.length) fail("duplicate clip slot");
    for (const l of s.lines) if (!s.characters.includes(l.character)) fail(`unknown character ${l.character}`);
    for (const c of s.clips) for (const id of c.lineIds) if (!lineIds.has(id)) fail(`clip ${c.slot}: unknown line ${id}`);
  });

export type Script = z.infer<typeof scriptSchema>;
