import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SLUG_RE } from "../lib/security";
import { outlineSchema, type Outline } from "./outline";

function outlineFile(dataDir: string, slug: string): string {
  if (!SLUG_RE.test(slug)) throw new Error("invalid reel name");
  return path.join(dataDir, "projects", slug, "story", "outline.json");
}

/** Save the story outline for a reel (`projects/<slug>/story/outline.json`). */
export function saveOutline(dataDir: string, slug: string, outline: Outline): void {
  const file = outlineFile(dataDir, slug);
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.part`;
  writeFileSync(tmp, JSON.stringify(outline, null, 2));
  renameSync(tmp, file);
}

/** The saved outline, or null when there is none or it is damaged. */
export function readOutline(dataDir: string, slug: string): Outline | null {
  const file = outlineFile(dataDir, slug);
  if (!existsSync(file)) return null;
  try {
    const parsed = outlineSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
