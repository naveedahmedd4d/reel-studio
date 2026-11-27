import { describe, expect, it } from "vitest";
import { alignClips, type SlotInput } from "../src/align/align";
import { timelineSchema } from "../src/schemas";

const beat = (id: string, start: number, end: number) => ({ id, start, end, kind: "speech" as const });
const slot = (s: string, beatId: string, clipDuration: number, chunks: [number, number][], text = "hello"): SlotInput =>
  ({ slot: s, beatId, clipDuration, chunks, text, language: "en" });
const run = (slots: SlotInput[], beats: ReturnType<typeof beat>[], durationSec: number) =>
  alignClips({ beats, slots, durationSec, lang: "en", audioSource: "clip_voice" });

describe("alignClips", () => {
  it("lands the clip's first word on the beat start", () => {
    const { timeline, report } = run([slot("G1", "b1", 4, [[0.5, 3.5]])], [beat("b1", 2, 5)], 8);
    const clip = timeline.pieces.find((p) => p.kind === "clip")!;
    expect(clip.at).toBeCloseTo(1.5);
    expect(clip.speed).toBe(1);
    expect(report[0]!.offsetMs).toBe(0);
    expect(timelineSchema.safeParse(timeline).success).toBe(true);
  });

  it("fills the lead-in and the tail with silent hold pieces up to the original length", () => {
    const { timeline } = run([slot("G1", "b1", 4, [[0.5, 3.5]])], [beat("b1", 2, 5)], 8);
    const kinds = timeline.pieces.map((p) => p.kind);
    expect(kinds).toEqual(["silent", "clip", "silent"]);
    const last = timeline.pieces.at(-1)!;
    expect(last.at + (last.srcEnd - last.srcStart)).toBeCloseTo(8);
    expect(timeline.durationSec).toBe(8);
  });

  it("speeds up a clip whose speech is longer than the slot, up to 1.3x, and reports the overrun", () => {
    const { timeline, report } = run([slot("G1", "b1", 6, [[0.2, 5.2]])], [beat("b1", 1, 4)], 8);
    const clip = timeline.pieces.find((p) => p.kind === "clip")!;
    expect(clip.speed).toBe(1.3);
    expect(report[0]!.overrunSec).toBeGreaterThan(0.8);
    expect(report[0]!.warnings).toContain("speech_longer_than_slot");
  });

  it("does not slow a short clip down", () => {
    const { timeline } = run([slot("G1", "b1", 4, [[0.5, 1.5]])], [beat("b1", 1, 5)], 8);
    expect(timeline.pieces.find((p) => p.kind === "clip")!.speed).toBe(1);
  });

  it("trims the clip head when the lead-in would start before time zero", () => {
    const { timeline, report } = run([slot("G1", "b1", 5, [[2, 3]])], [beat("b1", 0.5, 1.5)], 6);
    const clip = timeline.pieces.find((p) => p.kind === "clip")!;
    expect(clip.at).toBe(0);
    expect(clip.srcStart).toBeCloseTo(1.5);
    expect(report[0]!.offsetMs).toBe(0);
  });

  it("starts a late clip right after the previous one and warns about the delay", () => {
    const { report } = run(
      [slot("G1", "b1", 5, [[0, 4.5]]), slot("G2", "b2", 4, [[0.2, 2]])],
      [beat("b1", 0, 3), beat("b2", 3.2, 5)], 12,
    );
    expect(report[1]!.offsetMs).toBeGreaterThan(0);
    expect(report[1]!.warnings).toContain("started_late");
  });

  it("skips a clip with no speech and says so", () => {
    const { timeline, report } = run([slot("G1", "b1", 4, [])], [beat("b1", 1, 3)], 5);
    expect(timeline.pieces.some((p) => p.kind === "clip")).toBe(false);
    expect(report[0]!.warnings).toContain("no_speech");
  });

  it("puts a caption on the placed speech", () => {
    const { timeline } = run([slot("G1", "b1", 4, [[0.5, 3.5]], "salam")], [beat("b1", 2, 5)], 8);
    expect(timeline.captions).toEqual([{ start: 2, end: 5, text: "salam", language: "en" }]);
  });

  it("keeps pieces in order without overlap and never past the original length", () => {
    const { timeline } = run(
      [slot("G1", "b1", 4, [[0.3, 2.8]]), slot("G2", "b2", 6, [[0.3, 5.9]])],
      [beat("b1", 0.3, 3), beat("b2", 3.5, 6)], 7,
    );
    let t = 0;
    for (const p of timeline.pieces) {
      expect(p.at).toBeGreaterThanOrEqual(t - 0.001);
      t = p.at + (p.srcEnd - p.srcStart) / p.speed;
    }
    expect(t).toBeLessThanOrEqual(7.001);
  });
});
