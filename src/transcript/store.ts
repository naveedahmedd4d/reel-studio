import type { Files } from "../files";
import { SLUG_RE } from "../lib/security";
import { cleanSubtitles } from "./subtitles";

/** Where the text of a story came from. */
export type TranscriptSource = { kind: "captions" | "whisper" | "pasted" | "uploaded"; url?: string; language?: string };

export const MAX_TRANSCRIPT_TEXT = 200_000;

function reelDir(slug: string): string {
  if (!SLUG_RE.test(slug)) throw new Error("invalid reel name");
  return `projects/${slug}`;
}

/**
 * Save a story's text as the reel's transcript (`projects/<slug>/transcript.txt`), which the copy check and story mode read.
 * Captions and plain text are cleaned first. The text it replaces is kept as `transcript.previous.txt`.
 */
export async function saveTranscript(files: Files, slug: string, raw: string, source: TranscriptSource): Promise<{ chars: number; lines: number }> {
  const dir = reelDir(slug);
  if (raw.length > MAX_TRANSCRIPT_TEXT * 2) throw new Error(`the text is too long (over ${MAX_TRANSCRIPT_TEXT} characters)`);
  const text = cleanSubtitles(raw);
  if (!text) throw new Error("the text is empty after cleaning, so there is nothing to save");
  if (text.length > MAX_TRANSCRIPT_TEXT) throw new Error(`the text is too long (over ${MAX_TRANSCRIPT_TEXT} characters)`);

  const file = `${dir}/transcript.txt`;
  const previous = await files.readText(file);
  if (previous !== null) await files.writeText(`${dir}/transcript.previous.txt`, previous);
  await files.writeText(file, `${text}\n`);
  await files.writeText(`${dir}/source/source.json`, JSON.stringify(source, null, 2));
  return { chars: text.length, lines: text.split("\n").length };
}

/** The saved transcript and where it came from (empty text and no source when there is none yet). */
export async function readTranscript(files: Files, slug: string): Promise<{ text: string; source: TranscriptSource | null }> {
  const dir = reelDir(slug);
  const text = ((await files.readText(`${dir}/transcript.txt`)) ?? "").trim();
  let source: TranscriptSource | null = null;
  try { source = JSON.parse((await files.readText(`${dir}/source/source.json`)) ?? "") as TranscriptSource; } catch { /* no source note, or damaged */ }
  return { text, source };
}
