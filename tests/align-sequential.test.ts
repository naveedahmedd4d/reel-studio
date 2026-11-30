import { describe, expect, it } from "vitest";
import { alignSequential, type SeqSlot } from "../src/align/sequential";
import { timelineSchema } from "../src/schemas";

const speech = (slot: string, clipDuration: number, chunks: [number, number][], text = slot): SeqSlot => ({ slot, clipDuration, chunks, text, language: "en" });
const base = { lang: "en" as const, audioSource: "clip_voice" as const };

describe("alignSequential: clips with speech", () => {
  const r = alignSequential({ ...base, slots: [speech("G1", 8, [[1.0, 5.0]], "First"), speech("G2", 6, [[0.2, 3.0]], "Second")] });

  it("plays the clips back to back in script order, trimmed to the speech with a short lead-in and tail", () => {
    const [a, b] = r.timeline.pieces;
    expect(a).toMatchObject({ kind: "clip", clipSlot: "G1", srcStart: 0.85, srcEnd: 5.3, at: 0, speed: 1 });
    expect(b).toMatchObject({ kind: "clip", clipSlot: "G2", srcStart: 0.05, srcEnd: 3.3, at: 4.45, speed: 1 });
  });

  it("puts each caption on the words, on the final timeline", () => {
    expect(r.timeline.captions).toEqual([
      { start: 0.15, end: 4.15, text: "First", language: "en" },
      { start: 4.6, end: 7.4, text: "Second", language: "en" },
    ]);
  });

  it("is as long as the pieces added together", () => {
    expect(r.timeline.durationSec).toBeCloseTo(4.45 + 3.25, 3);
    expect(r.durationSec).toBeCloseTo(7.7, 3);
  });

  it("is a valid timeline", () => expect(() => timelineSchema.parse(r.timeline)).not.toThrow());

  it("never starts before the clip begins or ends after it finishes", () => {
    const t = alignSequential({ ...base, slots: [speech("G1", 3, [[0.05, 2.9]])] }).timeline;
    expect(t.pieces[0]).toMatchObject({ srcStart: 0, srcEnd: 3 });
  });
});

describe("alignSequential: clips with no speech heard", () => {
  it("plays the whole clip, captions all of it, and says so in the report", () => {
    const r = alignSequential({ ...base, slots: [speech("G1", 5, [], "Hello")] });
    expect(r.timeline.pieces[0]).toMatchObject({ srcStart: 0, srcEnd: 5 });
    expect(r.timeline.captions[0]).toMatchObject({ start: 0, end: 5, text: "Hello" });
    expect(r.report[0]?.warnings).toContain("no_speech");
  });
});

describe("alignSequential: format and settings", () => {
  it("carries the language, audio source and format into the timeline", () => {
    const t = alignSequential({ lang: "ur", audioSource: "clip_voice", format: "16:9", slots: [speech("G1", 4, [[0, 3]])] }).timeline;
    expect(t).toMatchObject({ lang: "ur", audioSource: "clip_voice", format: "16:9" });
  });

  it("gives an empty timeline for no clips", () => {
    const r = alignSequential({ ...base, slots: [] });
    expect(r.timeline.pieces).toEqual([]);
    expect(r.durationSec).toBe(0);
  });
});

describe("alignSequential: narrated scenes", () => {
  const narration = { id: "v1", key: "projects/r/voice/L1.mp3", durationSec: 4 };
  const quiet = (clipDuration: number): SeqSlot => ({ slot: "G1", clipDuration, chunks: [], text: "Once upon a time", language: "en", narration });

  it("lasts as long as the narration plus a lead-in and a pause, and keeps the clip's own sound low", () => {
    const r = alignSequential({ ...base, slots: [quiet(10)] });
    expect(r.timeline.pieces).toHaveLength(1);
    expect(r.timeline.pieces[0]).toMatchObject({ kind: "clip", srcStart: 0, srcEnd: 4.7, at: 0, speed: 1, gain: 0.3 });
    expect(r.timeline.durationSec).toBeCloseTo(4.7, 3);
  });

  it("starts the voice after the lead-in and captions exactly its words", () => {
    const t = alignSequential({ ...base, slots: [quiet(10)] }).timeline;
    expect(t.voiceovers).toEqual([{ id: "v1", key: "projects/r/voice/L1.mp3", at: 0.25, durationSec: 4, gain: 1 }]);
    expect(t.captions[0]).toMatchObject({ start: 0.25, end: 4.25, text: "Once upon a time" });
  });

  it("slows a slightly short clip to fill the narration", () => {
    const t = alignSequential({ ...base, slots: [quiet(4)] }).timeline;
    expect(t.pieces).toHaveLength(1);
    expect(t.pieces[0]?.speed).toBeCloseTo(4 / 4.7, 2);
    expect(t.durationSec).toBeCloseTo(4.7, 2);
  });

  it("slows a short clip no further than 0.7x and holds the last frame for the rest", () => {
    const r = alignSequential({ ...base, slots: [quiet(2)] });
    const [clip, hold] = r.timeline.pieces;
    expect(clip).toMatchObject({ kind: "clip", speed: 0.7 });
    expect(hold).toMatchObject({ kind: "silent", clipSlot: "G1" });
    expect(r.timeline.durationSec).toBeCloseTo(4.7, 2);
    expect(r.report[0]?.warnings).toContain("clip_shorter_than_narration");
  });

  it("puts narrated and spoken scenes one after the other, each voice at its own place", () => {
    const r = alignSequential({ ...base, slots: [speech("G1", 8, [[1, 5]]), { ...quiet(10), slot: "G2" }] });
    expect(r.timeline.voiceovers?.[0]?.at).toBeCloseTo(4.45 + 0.25, 3);
    expect(r.timeline.pieces.map((p) => p.clipSlot)).toEqual(["G1", "G2"]);
  });

  it("is a valid timeline", () => expect(() => timelineSchema.parse(alignSequential({ ...base, slots: [quiet(2)] }).timeline)).not.toThrow());
});

import { seqSlotsFromScript } from "../src/align/sequential";
import type { Script } from "../src/schemas";

describe("seqSlotsFromScript", () => {
  const script: Script = {
    schema: 1, title: "T", language: "mixed", characters: ["gendu", "junaid"],
    lines: [
      { id: "L1", character: "gendu", language: "ur", text: { ur: "سلام", roman: "Salam", en: "Hello" }, motion: "" },
      { id: "L2", character: "junaid", language: "en", text: { en: "Hi there" }, motion: "" },
      { id: "L3", character: "gendu", language: "en", text: { en: "Third" }, motion: "" },
    ],
    clips: [
      { slot: "G1", lineIds: ["L1"], references: [] },
      { slot: "G2", lineIds: ["L2"], references: [] },
      { slot: "G3", lineIds: ["L3"], references: [] },
    ],
  };
  const rows = [
    { slot: "G1", status: "ready", durationSec: 6, speechSegments: [[0.5, 4]] },
    { slot: "G2", status: "ready", durationSec: 5, speechSegments: null },
    { slot: "G3", status: "missing", durationSec: null, speechSegments: null },
  ];

  it("keeps ready clips in script order and skips the ones still missing", () => {
    expect(seqSlotsFromScript(script, rows, "ur").map((s) => s.slot)).toEqual(["G1", "G2"]);
  });

  it("uses Roman Urdu captions for an Urdu timeline and English ones for an English timeline", () => {
    expect(seqSlotsFromScript(script, rows, "ur")[0]?.text).toBe("Salam");
    expect(seqSlotsFromScript(script, rows, "en")[0]?.text).toBe("Hello");
  });

  it("falls back to whatever text the line has", () => {
    expect(seqSlotsFromScript(script, rows, "ur")[1]?.text).toBe("Hi there");
  });

  it("reads the measured speech, and treats none as an empty list", () => {
    const s = seqSlotsFromScript(script, rows, "ur");
    expect(s[0]).toMatchObject({ clipDuration: 6, chunks: [[0.5, 4]], language: "ur" });
    expect(s[1]?.chunks).toEqual([]);
  });

  it("attaches the narration made for a line", () => {
    const withVoice = seqSlotsFromScript(script, rows, "ur", { L2: { id: "n2", key: "projects/r/voice/L2.mp3", durationSec: 3 } });
    expect(withVoice[1]?.narration).toEqual({ id: "n2", key: "projects/r/voice/L2.mp3", durationSec: 3 });
    expect(withVoice[0]?.narration).toBeUndefined();
  });
});

describe("alignSequential: a narrated clip that has its own speech", () => {
  const withSpeech: SeqSlot = { slot: "G1", clipDuration: 10, chunks: [[1, 4]], text: "x", language: "en", narration: { id: "v1", key: "projects/r/voice/L1.mp3", durationSec: 4 } };

  it("is turned down much further so it does not talk over the narrator, and says so", () => {
    const r = alignSequential({ lang: "en", audioSource: "clip_voice", slots: [withSpeech] });
    expect(r.timeline.pieces[0]?.gain).toBe(0.1);
    expect(r.report[0]?.warnings).toContain("clip_has_speech_under_narration");
  });

  it("keeps the normal level when the clip is only picture and ambient sound", () => {
    const r = alignSequential({ lang: "en", audioSource: "clip_voice", slots: [{ ...withSpeech, chunks: [] }] });
    expect(r.timeline.pieces[0]?.gain).toBe(0.3);
    expect(r.report[0]?.warnings).not.toContain("clip_has_speech_under_narration");
  });
});
