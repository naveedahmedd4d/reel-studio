import { createHash } from "node:crypto";
import type { Script } from "../schemas";
import type { Manifest, ManifestItem } from "./manifest";

export const NARRATOR = "narrator";
type Line = Script["lines"][number];

export const isNarratorLine = (l: Pick<Line, "character">): boolean => l.character === NARRATOR;
export const narratorLines = (s: Pick<Script, "lines">): Line[] => s.lines.filter(isNarratorLine);

/** The words to speak and the language to speak them in. Urdu is read from the Urdu script, never from Roman Urdu. */
export function narrationFor(line: Line): { lang: "ur" | "en"; text: string } {
  if (line.language === "ur") {
    const text = line.text.ur?.trim();
    if (!text) throw new Error(`line ${line.id}: the narrator needs Urdu script text (ur:) to speak it in Urdu`);
    return { lang: "ur", text };
  }
  const text = line.text.en?.trim();
  if (!text) throw new Error(`line ${line.id}: the narrator needs English text (en:) to speak it in English`);
  return { lang: "en", text };
}

export interface VoiceSetting { voice: string; rate: string; pitch: string }
const DEFAULTS: Record<"ur" | "en", VoiceSetting> = {
  en: { voice: "en-US-AndrewNeural", rate: "-5%", pitch: "+0Hz" },
  ur: { voice: "ur-PK-AsadNeural", rate: "-5%", pitch: "+0Hz" },
};
const VOICE = /^[a-z]{2,3}-[A-Z]{2,4}-[A-Za-z]+Neural$/;
const RATE = /^[+-]\d{1,3}%$/;
const PITCH = /^[+-]\d{1,3}Hz$/;

/** A calm default voice per language, or the one given under "narrator" in characters.json. A value that is not a plain voice, rate or pitch is ignored. */
export function voiceFor(book: Record<string, { voices?: Record<string, { voice?: string; rate?: string; pitch?: string }> }>, lang: "ur" | "en"): VoiceSetting {
  const set = book[NARRATOR]?.voices?.[lang] ?? {};
  const d = DEFAULTS[lang];
  return {
    voice: set.voice && VOICE.test(set.voice) ? set.voice : d.voice,
    rate: set.rate && RATE.test(set.rate) ? set.rate : d.rate,
    pitch: set.pitch && PITCH.test(set.pitch) ? set.pitch : d.pitch,
  };
}

const PLAIN = /^[A-Za-z0-9_-]+$/;
export function narrationKey(slug: string, lineId: string): string {
  if (!PLAIN.test(slug) || !PLAIN.test(lineId)) throw new Error("invalid name for a narration file");
  return `projects/${slug}/voice/${lineId}.mp3`;
}

/** A short fingerprint of the words and voice, so a voice is made again only when one of them changed. */
export const textHash = (text: string, v: VoiceSetting): string => createHash("sha1").update(JSON.stringify({ text, v })).digest("hex").slice(0, 16);

/** Arguments for pipeline/tts.py. The words go in a file, never on the command line. */
export function ttsArgs(o: VoiceSetting & { textFile: string; out: string }): string[] {
  return ["--voice", o.voice, `--rate=${o.rate}`, `--pitch=${o.pitch}`, "--text-file", o.textFile, "--out", o.out];
}

/** Narrator lines of clips that are ready but have no voice yet. Align needs these made first. */
export function missingNarration(script: Script, manifest: Manifest, readySlots: readonly string[]): string[] {
  return script.clips.flatMap((c) => {
    const line = script.lines.find((l) => l.id === c.lineIds[0]);
    return line && isNarratorLine(line) && readySlots.includes(c.slot) && !manifest.items[line.id] ? [line.id] : [];
  });
}

/** Whether a narrator voice must be made: there is none, the words or voice changed, or its file is gone. */
export const shouldMake = (existing: ManifestItem | undefined, hash: string, fileExists: boolean): boolean => !existing || existing.hash !== hash || !fileExists;

/**
 * How many words a narrator line may have so it fits a clip: the speech has to fit after a short lead-in and a pause
 * (about 0.7 s together), at roughly 3 words a second for the default voice.
 */
export const narratorWordLimit = (clipSeconds: number): number => Math.max(6, Math.floor((clipSeconds - 0.7) * 3));
