import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SLUG_RE } from "../lib/security";
import { cleanSubtitles } from "./subtitles";

/** Where the text of a story came from. */
export type TranscriptSource = { kind: "captions" | "whisper" | "pasted" | "uploaded"; url?: string; language?: string };

export const MAX_TRANSCRIPT_TEXT = 200_000;

function reelDir(dataDir: string, slug: string): string {
  if (!SLUG_RE.test(slug)) throw new Error("invalid reel name");
  return path.join(dataDir, "projects", slug);
}

/**
 * Save a story's text as the reel's transcript (`projects/<slug>/transcript.txt`), which the copy check and story mode read.
 * Captions and plain text are cleaned first. The text it replaces is kept as `transcript.previous.txt`.
 */
export function saveTranscript(dataDir: string, slug: string, raw: string, source: TranscriptSource): { chars: number; lines: number } {
  const dir = reelDir(dataDir, slug);
  if (raw.length > MAX_TRANSCRIPT_TEXT * 2) throw new Error(`the text is too long (over ${MAX_TRANSCRIPT_TEXT} characters)`);
  const text = cleanSubtitles(raw);
  if (!text) throw new Error("the text is empty after cleaning, so there is nothing to save");
  if (text.length > MAX_TRANSCRIPT_TEXT) throw new Error(`the text is too long (over ${MAX_TRANSCRIPT_TEXT} characters)`);

  mkdirSync(path.join(dir, "source"), { recursive: true });
  const file = path.join(dir, "transcript.txt");
  if (existsSync(file)) copyFileSync(file, path.join(dir, "transcript.previous.txt"));
  const tmp = `${file}.part`;
  writeFileSync(tmp, `${text}\n`);
  renameSync(tmp, file); // never a half-written transcript
  writeFileSync(path.join(dir, "source", "source.json"), JSON.stringify(source, null, 2));
  return { chars: text.length, lines: text.split("\n").length };
}

/** The saved transcript and where it came from (empty text and no source when there is none yet). */
export function readTranscript(dataDir: string, slug: string): { text: string; source: TranscriptSource | null } {
  const dir = reelDir(dataDir, slug);
  const file = path.join(dir, "transcript.txt");
  const text = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
  let source: TranscriptSource | null = null;
  try { source = JSON.parse(readFileSync(path.join(dir, "source", "source.json"), "utf8")) as TranscriptSource; } catch { /* no source note, or damaged */ }
  return { text, source };
}
