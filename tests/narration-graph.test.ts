import { describe, expect, it } from "vitest";
import { buildGraph } from "../src/build/graph";
import { timelineSchema, type Timeline } from "../src/schemas";

const narrated: Timeline = timelineSchema.parse({
  schema: 1, lang: "en", durationSec: 8.7, audioSource: "clip_voice",
  pieces: [
    { id: "p1", kind: "clip", clipSlot: "G1", srcStart: 0, srcEnd: 4.7, at: 0, speed: 1, gain: 0.3 },
    { id: "p2", kind: "clip", clipSlot: "G2", srcStart: 0.5, srcEnd: 4.5, at: 4.7, speed: 1 },
  ],
  captions: [],
  voiceovers: [{ id: "v1", key: "projects/r/voice/L1.mp3", at: 0.25, durationSec: 4, gain: 1 }, { id: "v2", key: "projects/r/voice/L2.mp3", at: 5, durationSec: 3, gain: 0.8 }],
});
const clips = { G1: "/d/G1.mp4", G2: "/d/G2.mp4" };
const voices = { "projects/r/voice/L1.mp3": "/d/L1.mp3", "projects/r/voice/L2.mp3": "/d/L2.mp3" };

describe("buildGraph with a narrator", () => {
  const g = buildGraph(narrated, clips, "final", undefined, undefined, voices);

  it("adds each voice as an input after the clips", () => {
    expect(g.inputs).toEqual(["/d/G1.mp4", "/d/G2.mp4", "/d/L1.mp3", "/d/L2.mp3"]);
  });

  it("starts every voice at its place on the timeline and mixes them over the clips' sound", () => {
    expect(g.filter).toContain("[2:a]");
    expect(g.filter).toContain("adelay=250|250");
    expect(g.filter).toContain("adelay=5000|5000");
    expect(g.filter).toMatch(/\[ac\]\[vo0\]\[vo1\]amix=inputs=3:duration=first:normalize=0\[acv\]/);
  });

  it("applies a voice's own level", () => {
    expect(g.filter).toMatch(/\[3:a\][^;]*volume=0\.8/);
    expect(g.filter).not.toMatch(/\[2:a\][^;]*volume=/);
  });

  it("lowers only the clip whose gain says so", () => {
    const first = g.filter.split(";").find((x) => x.startsWith("[0:a]"))!;
    const second = g.filter.split(";").find((x) => x.startsWith("[1:a]"))!;
    expect(first).toContain("volume=0.3");
    expect(second).not.toContain("volume=");
  });

  it("levels the mixed sound at the end", () => {
    expect(g.filter).toMatch(/\[acv\]loudnorm/);
  });

  it("is exactly as long as the pieces added together, however many voices are mixed in", () => {
    expect(g.durationSec).toBeCloseTo(4.7 + 4.0, 2);
  });
});

describe("buildGraph with a narrator and music", () => {
  const g = buildGraph(narrated, clips, "final", undefined, { file: "/m.mp3" }, voices);

  it("puts the music after the voices and ducks it under the narrator too", () => {
    expect(g.musicIndex).toBe(4);
    expect(g.inputs[4]).toBe("/m.mp3");
    expect(g.filter).toContain("[acv]asplit=2[sp][sc]");
    expect(g.filter).toContain("sidechaincompress");
  });
});

describe("buildGraph narrator errors and old timelines", () => {
  it("names the voice file that is missing", () => {
    expect(() => buildGraph(narrated, clips, "final", undefined, undefined, { "projects/r/voice/L1.mp3": "/d/L1.mp3" })).toThrow(/voice.*L2/i);
  });

  it("does not change a timeline with no voice-overs", () => {
    const plain = { ...narrated, voiceovers: undefined, pieces: narrated.pieces.map((p) => ({ ...p, gain: undefined })) };
    const g = buildGraph(plain, clips, "final");
    expect(g.filter).not.toContain("amix");
    expect(g.filter).toContain("[ac]loudnorm");
    expect(g.inputs).toEqual(["/d/G1.mp4", "/d/G2.mp4"]);
  });

  it("treats a gain of 1 as no change", () => {
    const t = { ...narrated, voiceovers: undefined, pieces: narrated.pieces.map((p) => ({ ...p, gain: 1 })) };
    expect(buildGraph(t, clips, "final").filter).not.toContain("volume=");
  });
});
