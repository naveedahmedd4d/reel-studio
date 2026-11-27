import { beatsSchema, type Beats } from "../schemas";

export type Chunk = [start: number, end: number];

const MIN_SILENCE = 0.25; // shorter gaps are part of a phrase (same value as lipsync.py)
const MIN_CHUNK = 0.15; // ignore clicks and breaths

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Parse ffmpeg `silencedetect` output into speech chunks (what lies between the silences). */
export function chunksFromSilenceLog(log: string, total: number): Chunk[] {
  const starts = [...log.matchAll(/silence_start:\s*(-?[\d.]+)/g)].map((m) => Math.max(0, Number(m[1])));
  const ends = [...log.matchAll(/silence_end:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  const raw: Chunk[] = [];
  let cursor = 0;
  for (let i = 0; i < starts.length; i++) {
    if (starts[i]! - cursor > 0.001) raw.push([cursor, starts[i]!]);
    cursor = ends[i] ?? total;
  }
  if (total - cursor > 0.001) raw.push([cursor, total]);
  // Silences are detected finely so a quiet start is not mistaken for speech. Short pauses join into one phrase.
  const merged: Chunk[] = [];
  for (const c of raw) {
    const prev = merged.at(-1);
    if (prev && c[0] - prev[1] < MIN_SILENCE) prev[1] = c[1];
    else merged.push([c[0], c[1]]);
  }
  return merged.filter(([a, b]) => b - a >= MIN_CHUNK).map(([a, b]) => [round(a), round(b)]);
}

const FINE_SILENCE = 0.05; // report even short silences, then merge them in chunksFromSilenceLog
export const silenceArgs = (db = -35) => ["-af", `silencedetect=noise=${db}dB:d=${FINE_SILENCE}`, "-f", "null", "-"];

/**
 * Speech chunks -> beat sheet. Timings and word budgets only: the original wording is never stored here.
 * `wordsPerSec` comes from the voice you will use (reelgen assumes about 2.6 for English).
 */
export function chunksToBeats(
  chunks: Chunk[],
  opts: { durationSec: number; language: "ur" | "en" | "mixed"; wordsPerSec: number },
): Beats {
  return beatsSchema.parse({
    schema: 1,
    durationSec: opts.durationSec,
    language: opts.language,
    beats: chunks.map(([start, end], i) => ({
      id: `b${i + 1}`,
      start,
      end,
      kind: "speech",
      wordBudget: Math.max(1, Math.round((end - start) * opts.wordsPerSec)),
    })),
  });
}
