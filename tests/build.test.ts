import { describe, expect, it } from "vitest";
import { buildGraph, captionsToSrt, freezeTime, srtTime } from "../src/build/graph";
import type { Timeline } from "../src/schemas";

const timeline: Timeline = {
  schema: 1, lang: "ur", durationSec: 10, audioSource: "clip_voice",
  pieces: [
    { id: "p1", kind: "silent", clipSlot: "G1", srcStart: 0, srcEnd: 1.5, at: 0, speed: 1 },
    { id: "p2", kind: "clip", clipSlot: "G1", srcStart: 0, srcEnd: 3.75, at: 1.5, speed: 1 },
    { id: "p3", kind: "silent", clipSlot: "G1", srcStart: 0, srcEnd: 1, at: 5.25, speed: 1 },
    { id: "p4", kind: "clip", clipSlot: "G2", srcStart: 0.5, srcEnd: 5.7, at: 6.25, speed: 1.3 },
  ],
  captions: [{ start: 2, end: 5, text: "Salam", language: "ur" }],
};
const inputs = { G1: "/d/G1.mp4", G2: "/d/G2.mp4" };

describe("srt", () => {
  it("formats times as hh:mm:ss,mmm", () => {
    expect(srtTime(0)).toBe("00:00:00,000");
    expect(srtTime(3723.456)).toBe("01:02:03,456");
  });
  it("writes numbered cues", () => {
    expect(captionsToSrt(timeline.captions)).toBe("1\n00:00:02,000 --> 00:00:05,000\nSalam\n");
  });
});

describe("freezeTime", () => {
  it("holds the first frame before a clip starts", () => expect(freezeTime(timeline, timeline.pieces[0]!)).toBe(0));
  it("holds the last frame of the clip that just played", () => {
    expect(freezeTime(timeline, timeline.pieces[2]!)).toBeCloseTo(3.75 - 0.04);
  });
});

describe("buildGraph", () => {
  const g = buildGraph(timeline, inputs, "final");
  it("uses one input per piece", () => {
    expect(g.inputs).toEqual(["/d/G1.mp4", "/d/G1.mp4", "/d/G1.mp4", "/d/G2.mp4"]);
  });
  it("concatenates every piece", () => expect(g.filter).toContain("concat=n=4:v=1:a=1"));
  it("speeds up only the piece that needs it", () => {
    expect(g.filter.match(/atempo=1\.3/g)).toHaveLength(1);
    expect(g.filter).toContain("setpts=(PTS-STARTPTS)/1.3");
  });
  it("makes silent pieces from silence, not from the clip's audio", () => {
    expect(g.filter.match(/anullsrc/g)).toHaveLength(2);
  });
  it("scales to 1080x1920 for final and 540x960 for preview", () => {
    expect(g.filter).toContain("scale=1080:1920");
    expect(buildGraph(timeline, inputs, "preview").filter).toContain("scale=540:960");
  });
  it("outputs labelled video and audio", () => {
    expect(g.filter).toMatch(/\[v\]/);
    expect(g.filter).toMatch(/\[a\]/);
  });
  it("throws when a clip file is missing", () => {
    expect(() => buildGraph(timeline, { G1: "/d/G1.mp4" }, "final")).toThrow(/G2/);
  });
});
