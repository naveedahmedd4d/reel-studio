import { scriptSchema } from "../schemas";

const words = (s: string | undefined): number => (s ?? "").trim().split(/\s+/).filter(Boolean).length;

/**
 * The normal script schema, plus: only these characters may speak, and (optionally) a narrator line may have at most
 * `maxNarratorWords` words. A model that breaks either rule is told exactly what, and asked to fix it.
 */
export function scriptForCast(allowed: readonly string[], opts: { maxNarratorWords?: number } = {}) {
  return scriptSchema.superRefine((s, ctx) => {
    const unknown = s.characters.filter((c) => !allowed.includes(c));
    if (unknown.length) ctx.addIssue({ code: "custom", message: `unknown character ${unknown.join(", ")}: use only these characters: ${allowed.join(", ")}` });
    const max = opts.maxNarratorWords;
    if (max === undefined) return;
    for (const l of s.lines) {
      if (l.character !== "narrator") continue;
      const n = words(l.language === "ur" ? l.text.ur ?? l.text.roman : l.text.en);
      if (n > max) ctx.addIssue({ code: "custom", message: `line ${l.id}: a narrator line may have at most ${max} words so it fits the clip, but this one has ${n} words: shorten it` });
    }
  });
}
