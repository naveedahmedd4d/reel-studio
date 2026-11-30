import { timelineSchema, type Script, type Timeline, type VideoFormat } from "../schemas";

export interface SeqSlot {
  slot: string;
  clipDuration: number;
  /** Speech chunks heard in the clip's own audio, [start, end] seconds. */
  chunks: [number, number][];
  /** Caption text. */
  text: string;
  language: "ur" | "en";
  /** A narrator's voice for this scene (made by text-to-speech). The scene lasts as long as it does. */
  narration?: { id: string; key: string; durationSec: number };
}

export interface SeqInput {
  slots: SeqSlot[];
  lang: "ur" | "en";
  audioSource: "clip_voice" | "tts" | "original";
  format?: VideoFormat;
  /** Seconds kept before the first word and after the last word of a spoken clip. */
  leadIn?: number;
  tailPad?: number;
  /** Seconds of picture before a narrator starts, and the pause after. */
  narrationLead?: number;
  narrationTail?: number;
  /** How loud a clip's own sound stays under the narrator (0 to 1). */
  narrationGain?: number;
  /** The level for a narrated clip that has speech of its own, so two voices do not talk at once. */
  speechUnderNarrationGain?: number;
  /** A short clip is slowed down to fill the narration, but no further than this. */
  minSpeed?: number;
}

const ms = (n: number): number => Math.round(n * 1000) / 1000;

/**
 * Lay clips one after another in script order, with no original video to follow. A spoken clip is trimmed to its words
 * (plus a lead-in and tail). A narrated scene lasts as long as the narration: a long clip is cut, a short one is slowed
 * (never below `minSpeed`) and its last frame held for whatever is left. Captions sit on the words.
 */
export function alignSequential(input: SeqInput): { timeline: Timeline; report: NonNullable<Timeline["report"]>; durationSec: number } {
  const leadIn = input.leadIn ?? 0.15;
  const tailPad = input.tailPad ?? 0.3;
  const narrationLead = input.narrationLead ?? 0.25;
  const narrationTail = input.narrationTail ?? 0.45;
  const narrationGain = input.narrationGain ?? 0.3;
  const speechUnderGain = input.speechUnderNarrationGain ?? 0.1;
  const minSpeed = input.minSpeed ?? 0.7;

  const pieces: Timeline["pieces"] = [];
  const captions: Timeline["captions"] = [];
  const voiceovers: NonNullable<Timeline["voiceovers"]> = [];
  const report: NonNullable<Timeline["report"]> = [];
  let cursor = 0;
  const add = (p: Omit<Timeline["pieces"][number], "id">) => pieces.push({ id: `p${pieces.length + 1}`, ...p });

  for (const s of input.slots) {
    const warnings: string[] = [];
    if (s.narration) {
      const need = narrationLead + s.narration.durationSec + narrationTail;
      const speed = s.clipDuration >= need ? 1 : Math.max(minSpeed, s.clipDuration / need);
      const srcEnd = ms(Math.min(s.clipDuration, need * speed));
      const played = (srcEnd - 0) / speed;
      const talky = s.chunks.length > 0;
      if (talky) warnings.push("clip_has_speech_under_narration");
      add({ kind: "clip", clipSlot: s.slot, srcStart: 0, srcEnd, at: ms(cursor), speed: ms(speed), gain: talky ? Math.min(narrationGain, speechUnderGain) : narrationGain });
      if (played < need - 0.02) {
        add({ kind: "silent", clipSlot: s.slot, srcStart: 0, srcEnd: ms(need - played), at: ms(cursor + played), speed: 1 });
        warnings.push("clip_shorter_than_narration");
      }
      const at = ms(cursor + narrationLead);
      voiceovers.push({ id: s.narration.id, key: s.narration.key, at, durationSec: ms(s.narration.durationSec), gain: 1 });
      captions.push({ start: at, end: ms(at + s.narration.durationSec), text: s.text, language: s.language });
      report.push({ slot: s.slot, speed: ms(speed), warnings });
      cursor = ms(cursor + need);
      continue;
    }
    if (s.chunks.length === 0) {
      warnings.push("no_speech");
      add({ kind: "clip", clipSlot: s.slot, srcStart: 0, srcEnd: ms(s.clipDuration), at: ms(cursor), speed: 1 });
      captions.push({ start: ms(cursor), end: ms(cursor + s.clipDuration), text: s.text, language: s.language });
      report.push({ slot: s.slot, speed: 1, warnings });
      cursor = ms(cursor + s.clipDuration);
      continue;
    }
    const first = s.chunks[0]![0];
    const last = s.chunks.at(-1)![1];
    const srcStart = ms(Math.max(0, first - leadIn));
    const srcEnd = ms(Math.min(s.clipDuration, last + tailPad));
    add({ kind: "clip", clipSlot: s.slot, srcStart, srcEnd, at: ms(cursor), speed: 1 });
    captions.push({ start: ms(cursor + (first - srcStart)), end: ms(cursor + (Math.min(last, s.clipDuration) - srcStart)), text: s.text, language: s.language });
    report.push({ slot: s.slot, speed: 1, warnings });
    cursor = ms(cursor + (srcEnd - srcStart));
  }

  const timeline = timelineSchema.parse({
    schema: 1, lang: input.lang, durationSec: ms(cursor), audioSource: input.audioSource,
    ...(input.format ? { format: input.format } : {}), pieces, captions, ...(voiceovers.length ? { voiceovers } : {}), report,
  });
  return { timeline, report, durationSec: ms(cursor) };
}

interface ClipRowLike {
  slot: string;
  status: string;
  durationSec: number | null;
  speechSegments: unknown;
}

/** Turn a script and its uploaded clips into the input for `alignSequential`: ready clips only, in script order. */
export function seqSlotsFromScript(
  script: Script,
  rows: readonly ClipRowLike[],
  lang: "ur" | "en",
  narrations: Record<string, { id: string; key: string; durationSec: number }> = {},
): SeqSlot[] {
  return script.clips.flatMap((c) => {
    const row = rows.find((r) => r.slot === c.slot);
    const line = script.lines.find((l) => l.id === c.lineIds[0]);
    if (!row || row.status !== "ready" || !row.durationSec || !line) return [];
    const t = line.text;
    const text = (lang === "en" ? t.en ?? t.roman ?? t.ur : t.roman ?? t.en ?? t.ur) ?? "";
    const narration = narrations[line.id];
    return [{
      slot: c.slot, clipDuration: row.durationSec, text, language: line.language,
      chunks: (row.speechSegments as [number, number][] | null) ?? [],
      ...(narration ? { narration } : {}),
    }];
  });
}
