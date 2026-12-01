import { z } from "zod";
import type { Files } from "../files";
import { SLUG_RE } from "../lib/security";

const item = z.object({ id: z.string().min(1), key: z.string().min(1), durationSec: z.number().positive(), hash: z.string().min(1) });
const manifestSchema = z.object({ version: z.literal(1), items: z.record(z.string(), item) });
export type Manifest = z.infer<typeof manifestSchema>;
export type ManifestItem = z.infer<typeof item>;

function manifestKey(slug: string): string {
  if (!SLUG_RE.test(slug)) throw new Error("invalid reel name");
  return `projects/${slug}/voice/narration.json`;
}

/** What narrator voices exist for a reel (line id -> its file, length and a fingerprint of the words and voice). Empty if none, or damaged. */
export async function readManifest(files: Files, slug: string): Promise<Manifest> {
  const text = await files.readText(manifestKey(slug));
  if (text === null) return { version: 1, items: {} };
  try {
    const parsed = manifestSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : { version: 1, items: {} };
  } catch {
    return { version: 1, items: {} };
  }
}

export async function writeManifest(files: Files, slug: string, manifest: Manifest): Promise<void> {
  await files.writeText(manifestKey(slug), JSON.stringify(manifest, null, 2));
}

/** What `align` needs for each narrated line: the voice's id, file and length. */
export async function readNarrations(files: Files, slug: string): Promise<Record<string, { id: string; key: string; durationSec: number }>> {
  return Object.fromEntries(Object.entries((await readManifest(files, slug)).items).map(([line, m]) => [line, { id: m.id, key: m.key, durationSec: m.durationSec }]));
}
