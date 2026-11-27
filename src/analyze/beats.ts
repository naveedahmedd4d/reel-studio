import { beatsSchema, type Beats } from "../schemas";

export type Chunk = [start: number, end: number];

const MIN_SILENCE = 0.25; // shorter gaps are part of a phrase (same value as lipsync.py)
const MIN_CHUNK = 0.15; // ignore clicks and breaths

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Parse ffmpeg `silencedetect` output into speech chunks (what lies between the silences). */
export function chunksFromSilenceLog(log: string, total: number): Chunk[] {
  const starts = [...log.matchAll(/silence_start:\s*(-?[\d.]+)/g)].map((m) => Math.max(0, Number(m[1])));
  const ends = [...log.matchAll(/silence_end:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  const out: Chunk[] = [];
  let cursor = 0;
  for (let i = 0; i < starts.length; i++) {
    if (starts[i]! - cursor >= MIN_CHUNK) out.push([round(cursor), round(starts[i]!)]);
    cursor = ends[i] ?? total;
  }
  if (total - cursor >= MIN_CHUNK) out.push([round(cursor), round(total)]);
  return out;
}

export const silenceArgs = (db = -35) => ["-af", `silencedetect=noise=${db}dB:d=${MIN_SILENCE}`, "-f", "null", "-"];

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
