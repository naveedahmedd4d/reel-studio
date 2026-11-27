import { describe, expect, it } from "vitest";
import { parseSrt, projectToScript, buildTimeline } from "../src/backfill/convert";
import { scriptSchema, timelineSchema } from "../src/schemas";

const project = {
  title: "Office skit",
  scenes: [
    { character: "gendu", motion: "waves", en: "Hi", ur: "سلام", roman: "salam" },
    { character: "junaid", motion: "nods", en: "Yo", ur: "یو", roman: "yo" },
  ],
};
const chars = { gendu: { image: "Characters/gendu.jpg" }, junaid: { image: "Characters/junaid.jpg" } };

describe("parseSrt", () => {
  it("parses cues into seconds", () => {
    const srt = "1\n00:00:00,500 --> 00:00:03,250\nsalam\n\n2\n00:00:04,000 --> 00:00:05,000\nline one\nline two\n";
    expect(parseSrt(srt)).toEqual([
      { start: 0.5, end: 3.25, text: "salam" },
      { start: 4, end: 5, text: "line one\nline two" },
    ]);
  });
  it("returns nothing for empty input", () => expect(parseSrt("")).toEqual([]));
});

describe("projectToScript", () => {
  it("makes one line and one clip per scene and passes the schema", () => {
    const s = projectToScript(project, chars);
    expect(scriptSchema.safeParse(s).success).toBe(true);
    expect(s.lines.map((l) => l.id)).toEqual(["L1", "L2"]);
    expect(s.clips.map((c) => [c.slot, c.lineIds])).toEqual([["G1", ["L1"]], ["G2", ["L2"]]]);
    expect(s.characters).toEqual(["gendu", "junaid"]);
    expect(s.clips[0]!.references).toEqual([{ character: "gendu", image: "Characters/gendu.jpg" }]);
  });
  it("throws on an unknown character", () => {
    expect(() => projectToScript(project, { gendu: chars.gendu })).toThrow(/junaid/);
  });
});

describe("buildTimeline", () => {
  const cues = [{ start: 0.4, end: 4.4, text: "salam" }, { start: 4.9, end: 8.4, text: "yo" }];
  it("lays scenes end to end and passes the schema", () => {
    const t = buildTimeline({ lang: "ur", segDurations: [4.5, 4.3], readySlots: new Set(["G1", "G2"]), cues, audioSource: "tts" });
    expect(timelineSchema.safeParse(t).success).toBe(true);
    expect(t.pieces.map((p) => p.at)).toEqual([0, 4.5]);
    expect(t.durationSec).toBeCloseTo(8.8);
    expect(t.captions).toHaveLength(2);
  });
  it("uses a silent piece when the clip is missing", () => {
    const t = buildTimeline({ lang: "en", segDurations: [4.5, 4.3], readySlots: new Set(["G1"]), cues, audioSource: "tts" });
    expect(t.pieces.map((p) => p.kind)).toEqual(["clip", "silent"]);
  });
});
