import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { SLUG_RE } from "../lib/security";

const item = z.object({ id: z.string().min(1), key: z.string().min(1), durationSec: z.number().positive(), hash: z.string().min(1) });
const manifestSchema = z.object({ version: z.literal(1), items: z.record(z.string(), item) });
export type Manifest = z.infer<typeof manifestSchema>;
export type ManifestItem = z.infer<typeof item>;

function manifestFile(dataDir: string, slug: string): string {
  if (!SLUG_RE.test(slug)) throw new Error("invalid reel name");
  return path.join(dataDir, "projects", slug, "voice", "narration.json");
}

/** What narrator voices exist for a reel (line id -> its file, length and a fingerprint of the words and voice). Empty if none, or damaged. */
export function readManifest(dataDir: string, slug: string): Manifest {
  const file = manifestFile(dataDir, slug);
  if (!existsSync(file)) return { version: 1, items: {} };
  try {
    const parsed = manifestSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return parsed.success ? parsed.data : { version: 1, items: {} };
  } catch {
    return { version: 1, items: {} };
  }
}

export function writeManifest(dataDir: string, slug: string, manifest: Manifest): void {
  const file = manifestFile(dataDir, slug);
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.part`;
  writeFileSync(tmp, JSON.stringify(manifest, null, 2));
  renameSync(tmp, file);
}

/** What `align` needs for each narrated line: the voice's id, file and length. */
export function readNarrations(dataDir: string, slug: string): Record<string, { id: string; key: string; durationSec: number }> {
  return Object.fromEntries(Object.entries(readManifest(dataDir, slug).items).map(([line, m]) => [line, { id: m.id, key: m.key, durationSec: m.durationSec }]));
}
