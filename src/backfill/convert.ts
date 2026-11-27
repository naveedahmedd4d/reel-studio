import { scriptSchema, timelineSchema, type Script, type Timeline } from "../schemas";

export interface Cue { start: number; end: number; text: string }

export function parseSrt(srt: string): Cue[] {
  const toSec = (t: string) => {
    const m = /^(\d+):(\d+):(\d+)[,.](\d+)$/.exec(t.trim());
    if (!m) throw new Error(`bad SRT time: ${t}`);
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
  };
  return srt
    .split(/\r?\n\r?\n/)
    .map((b) => b.trim().split(/\r?\n/))
    .filter((l) => l.length >= 3)
    .map((l) => {
      const [a, b] = l[1]!.split("-->");
      return { start: toSec(a!), end: toSec(b!), text: l.slice(2).join("\n") };
    });
}

interface Project {
  title: string;
  scenes: { character: string; motion?: string; en?: string; ur?: string; roman?: string }[];
}

/** Old reelgen project JSON -> script.json v1. One scene = one line = one clip slot. */
export function projectToScript(project: Project, chars: Record<string, { image: string }>): Script {
  const characters = [...new Set(project.scenes.map((s) => s.character))];
  for (const c of characters) if (!chars[c]) throw new Error(`unknown character ${c}`);
  return scriptSchema.parse({
    schema: 1,
    title: project.title,
    language: "mixed",
    characters,
    lines: project.scenes.map((s, i) => ({
      id: `L${i + 1}`,
      character: s.character,
      language: "ur",
      text: { en: s.en, ur: s.ur, roman: s.roman },
      motion: s.motion ?? "",
    })),
    clips: project.scenes.map((s, i) => ({
      slot: `G${i + 1}`,
      lineIds: [`L${i + 1}`],
      references: [{ character: s.character, image: chars[s.character]!.image }],
    })),
  });
}

const round = (n: number) => Math.round(n * 1000) / 1000;

export function buildTimeline(a: {
  lang: "ur" | "en";
  segDurations: number[];
  readySlots: Set<string>;
  cues: Cue[];
  audioSource: "clip_voice" | "tts" | "original";
}): Timeline {
  let at = 0;
  const pieces = a.segDurations.map((dur, i) => {
    const slot = `G${i + 1}`;
    const p = {
      id: `p${i + 1}`,
      kind: a.readySlots.has(slot) ? ("clip" as const) : ("silent" as const),
      ...(a.readySlots.has(slot) ? { clipSlot: slot } : {}),
      srcStart: 0,
      srcEnd: round(dur),
      at: round(at),
      speed: 1,
    };
    at += dur;
    return p;
  });
  return timelineSchema.parse({
    schema: 1,
    lang: a.lang,
    durationSec: round(at),
    audioSource: a.audioSource,
    pieces,
    captions: a.cues.map((c) => ({ start: c.start, end: c.end, text: c.text, language: a.lang })),
  });
}
