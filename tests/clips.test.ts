import { describe, expect, it } from "vitest";
import { clipWarnings, matchSlot, parseProbe } from "../src/clips/probe";

describe("matchSlot", () => {
  it.each([
    ["G1.mp4", "G1"], ["g12.mov", "G12"], ["scene03.mp4", "G3"], ["Scene 7 final.mp4", "G7"],
    ["clip_2.mp4", "G2"], ["04.mp4", "G4"], ["G3 (1).mp4", "G3"],
  ])("maps %s to %s", (name, slot) => expect(matchSlot(name)).toBe(slot));
  it.each(["notes.txt", "intro.mp4", ".DS_Store", "G.mp4"])("does not match %s", (name) => expect(matchSlot(name)).toBeNull());
});

const stderr = `
  Duration: 00:00:07.93, start: 0.000000, bitrate: 2326 kb/s
  Stream #0:0[0x1](und): Video: h264 (High), yuv420p(tv), 720x1280 [SAR 1:1 DAR 9:16], 2200 kb/s, 24 fps
  Stream #0:1[0x2](und): Audio: aac (LC), 48000 Hz, stereo, fltp, 128 kb/s`;

describe("parseProbe", () => {
  it("reads size, duration and audio", () => {
    expect(parseProbe(stderr)).toEqual({ width: 720, height: 1280, durationSec: 7.93, hasAudio: true });
  });
  it("reports no audio when there is no audio stream", () => {
    expect(parseProbe(stderr.replace(/\n.*Audio:.*/, "")).hasAudio).toBe(false);
  });
  it("throws when it is not a video", () => expect(() => parseProbe("nothing")).toThrow(/video/i));
});

describe("clipWarnings", () => {
  const ok = { width: 720, height: 1280, durationSec: 6, hasAudio: true };
  it("is empty for a good clip", () => expect(clipWarnings(ok, [[0.5, 4]])).toEqual([]));
  it("flags a landscape clip", () => expect(clipWarnings({ ...ok, width: 1280, height: 720 }, [[0.5, 4]])).toContain("wrong_shape"));
  it("flags missing audio", () => expect(clipWarnings({ ...ok, hasAudio: false }, [])).toContain("no_audio"));
  it("flags a clip with audio but no speech", () => expect(clipWarnings(ok, [])).toContain("no_speech"));
  it("flags a very short clip", () => expect(clipWarnings({ ...ok, durationSec: 0.5 }, [[0, 0.4]])).toContain("too_short"));
});
