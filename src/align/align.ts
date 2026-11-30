import { MAX_SPEED, timelineSchema, type Timeline, type VideoFormat } from "../schemas";
import type { Beat } from "../schemas/beats";

export interface SlotInput {
  slot: string;
  beatId: string;
  clipDuration: number;
  /** Speech chunks measured in the clip's own audio, [start, end] in seconds. */
  chunks: [number, number][];
  /** Caption text for this slot. */
  text: string;
  language: "ur" | "en";
}

export interface AlignInput {
  beats: Beat[];
  slots: SlotInput[];
  durationSec: number;
  lang: "ur" | "en";
  audioSource: "clip_voice" | "tts" | "original";
  format?: VideoFormat;
  maxSpeed?: number;
  tailPad?: number;
  /** Keep playing a clip after its last word until the next clip starts (default true). Off = freeze right after the speech. */
  extendIntoGaps?: boolean;
}

const ms = (n: number) => Math.round(n * 1000) / 1000;
const MIN_FILL = 0.02;
const LATE_MS = 50;

/**
 * Place each clip so the first word it speaks lands on the matching beat of the original.
 * A clip whose speech is longer than its slot is sped up (at most `maxSpeed`), never slowed down.
 * Gaps are filled with silent holds so the result is exactly as long as the original.
 * Limitation: pauses inside a clip are not re-timed yet; only the start is matched and the speed handles the length.
 */
export function alignClips(input: AlignInput): { timeline: Timeline; report: NonNullable<Timeline["report"]>; frozenSec: number } {
  const maxSpeed = input.maxSpeed ?? MAX_SPEED;
  const tailPad = input.tailPad ?? 0.25;
  const report: NonNullable<Timeline["report"]> = [];
  const placed: { slot: string; at: number; srcStart: number; srcEnd: number; speed: number; clipDuration: number }[] = [];
  const captions: Timeline["captions"] = [];
  let cursor = 0;

  for (const s of input.slots) {
    const beat = input.beats.find((b) => b.id === s.beatId);
    const warnings: string[] = [];
    if (!beat) {
      report.push({ slot: s.slot, beatId: s.beatId, warnings: ["no_beat"] });
      continue;
    }
    if (s.chunks.length === 0) {
      report.push({ slot: s.slot, beatId: beat.id, slotStart: beat.start, warnings: ["no_speech"] });
      continue;
    }
    const cs0 = s.chunks[0]![0];
    const cse = s.chunks.at(-1)![1];
    const speechDur = cse - cs0;
    const slotDur = beat.end - beat.start;
    const speed = Math.min(maxSpeed, Math.max(1, speechDur / slotDur));
    if (speechDur / slotDur > maxSpeed + 1e-9) warnings.push("speech_longer_than_slot");

    const desired = beat.start - cs0 / speed;
    let at = desired;
    let srcStart = 0;
    if (desired < cursor) {
      at = cursor;
      srcStart = Math.min(cs0, Math.max(0, cs0 - (beat.start - cursor) * speed));
    }
    const speechStart = at + (cs0 - srcStart) / speed;
    const speechEnd = speechStart + speechDur / speed;
    const srcEnd = Math.min(s.clipDuration, cse + tailPad);
    const offsetMs = Math.round((speechStart - beat.start) * 1000);
    if (offsetMs > LATE_MS) warnings.push("started_late");

    placed.push({ slot: s.slot, at: ms(at), srcStart: ms(srcStart), srcEnd: ms(srcEnd), speed, clipDuration: s.clipDuration });
    captions.push({ start: ms(speechStart), end: ms(Math.min(speechEnd, input.durationSec)), text: s.text, language: s.language });
    report.push({
      slot: s.slot, beatId: beat.id, slotStart: beat.start, placedSpeechStart: ms(speechStart), offsetMs,
      speed: ms(speed), overrunSec: ms(Math.max(0, speechEnd - beat.end)), warnings,
    });
    cursor = at + (srcEnd - srcStart) / speed;
  }

  // Use the clip's own footage after the last word, up to where the next clip starts (or the original ends),
  // so the picture keeps moving. Only when a clip runs out of footage does the last frame freeze.
  if (input.extendIntoGaps !== false) {
    placed.forEach((p, i) => {
      const limit = i + 1 < placed.length ? placed[i + 1]!.at : input.durationSec;
      const reach = p.srcStart + Math.max(0, limit - p.at) * p.speed;
      const srcEnd = ms(Math.min(p.clipDuration, Math.max(p.srcEnd, reach)));
      const extra = (srcEnd - p.srcEnd) / p.speed;
      if (extra > 0) report.find((r) => r.slot === p.slot)!.extraFootageSec = ms(extra);
      p.srcEnd = srcEnd;
    });
  }

  // Never run past the original: trim the last clip if needed.
  const last = placed.at(-1);
  if (last && last.at + (last.srcEnd - last.srcStart) / last.speed > input.durationSec) {
    const over = last.at + (last.srcEnd - last.srcStart) / last.speed - input.durationSec;
    last.srcEnd = ms(Math.max(last.srcStart + 0.1, last.srcEnd - over * last.speed));
    report.find((r) => r.slot === last.slot)?.warnings.push("trimmed_to_original_length");
  }

  const pieces: Timeline["pieces"] = [];
  let t = 0;
  const hold = (until: number, slot: string) => {
    if (until - t < MIN_FILL) return;
    pieces.push({ id: `p${pieces.length + 1}`, kind: "silent", clipSlot: slot, srcStart: 0, srcEnd: ms(until - t), at: ms(t), speed: 1 });
    t = until;
  };
  placed.forEach((p, i) => {
    hold(p.at, i === 0 ? p.slot : placed[i - 1]!.slot);
    pieces.push({ id: `p${pieces.length + 1}`, kind: "clip", clipSlot: p.slot, srcStart: p.srcStart, srcEnd: p.srcEnd, at: p.at, speed: ms(p.speed) });
    t = p.at + (p.srcEnd - p.srcStart) / p.speed;
  });
  if (last) hold(input.durationSec, last.slot);

  const frozenSec = ms(pieces.filter((p) => p.kind === "silent").reduce((a, p) => a + (p.srcEnd - p.srcStart), 0));
  const timeline = timelineSchema.parse({
    schema: 1, lang: input.lang, durationSec: input.durationSec, audioSource: input.audioSource, ...(input.format ? { format: input.format } : {}), pieces, captions, report,
  });
  return { timeline, report, frozenSec };
}
