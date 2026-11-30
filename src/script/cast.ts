import { scriptSchema } from "../schemas";

/** The normal script schema, plus: only these characters may speak. A model that invents one is told which, and asked to fix it. */
export function scriptForCast(allowed: readonly string[]) {
  return scriptSchema.superRefine((s, ctx) => {
    const unknown = s.characters.filter((c) => !allowed.includes(c));
    if (unknown.length) ctx.addIssue({ code: "custom", message: `unknown character ${unknown.join(", ")}: use only these characters: ${allowed.join(", ")}` });
  });
}
