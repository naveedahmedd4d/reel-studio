import type { Files } from "../files";
import { SLUG_RE } from "../lib/security";
import { outlineSchema, type Outline } from "./outline";

function outlineKey(slug: string): string {
  if (!SLUG_RE.test(slug)) throw new Error("invalid reel name");
  return `projects/${slug}/story/outline.json`;
}

/** Save the story outline for a reel (`projects/<slug>/story/outline.json`). */
export async function saveOutline(files: Files, slug: string, outline: Outline): Promise<void> {
  await files.writeText(outlineKey(slug), JSON.stringify(outline, null, 2));
}

/** The saved outline, or null when there is none or it is damaged. */
export async function readOutline(files: Files, slug: string): Promise<Outline | null> {
  const text = await files.readText(outlineKey(slug));
  if (text === null) return null;
  try {
    const parsed = outlineSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
