import { describe, expect, it } from "vitest";
import { alignClips, type SlotInput } from "../src/align/align";
import { timelineSchema } from "../src/schemas";

const beat = (id: string, start: number, end: number) => ({ id, start, end, kind: "speech" as const });
const slot = (s: string, beatId: string, clipDuration: number, chunks: [number, number][], text = "hello"): SlotInput =>
  ({ slot: s, beatId, clipDuration, chunks, text, language: "en" });
const run = (slots: SlotInput[], beats: ReturnType<typeof beat>[], durationSec: number, extendIntoGaps = true) =>
  alignClips({ beats, slots, durationSec, lang: "en", audioSource: "clip_voice", extendIntoGaps });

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


describe("alignClips: use the clip's spare footage instead of freezing", () => {
  const two = (clipA: number, clipB = 4, duration = 12, extend = true) =>
    run([slot("G1", "b1", clipA, [[0.5, 2.5]]), slot("G2", "b2", clipB, [[0.2, 1.8]])], [beat("b1", 1, 3), beat("b2", 5, 6.6)], duration, extend);

  it("keeps playing a clip until the next clip starts, so nothing freezes between them", () => {
    const { timeline } = two(6);
    const [first, second] = timeline.pieces.filter((p) => p.kind === "clip");
    expect(first!.at + (first!.srcEnd - first!.srcStart) / first!.speed).toBeCloseTo(second!.at, 2);
    expect(timeline.pieces.filter((p) => p.kind === "silent").some((p) => p.at > first!.at && p.at < second!.at)).toBe(false);
  });

  it("freezes only after the clip runs out of footage", () => {
    const { timeline } = two(3);
    const first = timeline.pieces.find((p) => p.kind === "clip")!;
    expect(first.srcEnd).toBe(3);
    const hold = timeline.pieces.find((p) => p.kind === "silent" && p.at > first.at)!;
    expect(hold.at).toBeCloseTo(first.at + 3, 2);
  });

  it("plays the last clip on towards the end of the original", () => {
    const { timeline, frozenSec } = two(6, 9, 9.5);
    const last = timeline.pieces.filter((p) => p.kind === "clip").at(-1)!;
    expect(last.at + (last.srcEnd - last.srcStart) / last.speed).toBeCloseTo(9.5, 2);
    expect(frozenSec).toBeCloseTo(0.5, 1); // only the 0.5 s lead-in before the first clip is a held frame
  });

  it("respects the speed when extending", () => {
    const { timeline } = run([slot("G1", "b1", 8, [[0, 5]]), slot("G2", "b2", 4, [[0.2, 1.8]])], [beat("b1", 0, 3), beat("b2", 7, 8.6)], 10);
    const first = timeline.pieces.find((p) => p.kind === "clip")!;
    expect(first.speed).toBe(1.3);
    expect(first.at + (first.srcEnd - first.srcStart) / first.speed).toBeLessThanOrEqual(timeline.pieces.filter((p) => p.kind === "clip")[1]!.at + 0.002);
  });

  it("does not move where speech starts", () => {
    const { report } = two(6);
    expect(report.map((r) => r.offsetMs)).toEqual([0, 0]);
  });

  it("can be switched off", () => {
    const { timeline } = two(6, 4, 12, false);
    const first = timeline.pieces.find((p) => p.kind === "clip")!;
    expect(first.srcEnd).toBeCloseTo(2.75);
  });

  it("reports how much footage was added and how long the picture is frozen", () => {
    const on = two(6);
    const off = two(6, 4, 12, false);
    expect(on.report[0]!.extraFootageSec).toBeGreaterThan(1);
    expect(off.frozenSec).toBeGreaterThan(on.frozenSec);
  });
});
