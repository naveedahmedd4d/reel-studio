import { describe, expect, it } from "vitest";
import { beatsSchema, scriptSchema, timelineSchema, relativeKey } from "../src/schemas";

const beats = {
  schema: 1,
  durationSec: 12,
  language: "ur",
  beats: [
    { id: "b1", start: 0, end: 2.4, kind: "speech", speaker: "A", language: "ur", emotion: "shock", wordBudget: 7 },
    { id: "b2", start: 2.4, end: 5, kind: "action" },
  ],
};

const script = {
  schema: 1,
  title: "T",
  language: "mixed",
  characters: ["naveed", "amina"],
  lines: [
    { id: "L1", character: "naveed", language: "ur", text: { ur: "سلام", roman: "salam", en: "hi" }, motion: "waves" },
    { id: "L2", character: "amina", language: "en", text: { en: "hello" }, motion: "nods" },
  ],
  clips: [
    { slot: "G1", lineIds: ["L1"], references: [{ character: "naveed", image: "Characters/naveed.jpg" }] },
    { slot: "G2", lineIds: ["L2"], references: [] },
  ],
};

const timeline = {
  schema: 1,
  lang: "ur",
  durationSec: 10,
  audioSource: "tts",
  pieces: [
    { id: "p1", kind: "clip", clipSlot: "G1", srcStart: 0, srcEnd: 4, at: 0, speed: 1 },
    { id: "p2", kind: "silent", srcStart: 0, srcEnd: 6, at: 4, speed: 1 },
  ],
  captions: [{ start: 0.5, end: 3.5, text: "salam" }],
};

describe("relativeKey", () => {
  it.each(["projects/a/clips/x.mp4", "out/a-en.mp4"])("accepts %s", (k) => {
    expect(relativeKey.safeParse(k).success).toBe(true);
  });
  it.each(["/etc/passwd", "../x.mp4", "a/../../x", "C:\\x", ""])("rejects %s", (k) => {
    expect(relativeKey.safeParse(k).success).toBe(false);
  });
});

describe("beatsSchema", () => {
  it("accepts a valid beat sheet", () => expect(beatsSchema.safeParse(beats).success).toBe(true));
  it("rejects a beat that ends before it starts", () => {
    const bad = structuredClone(beats);
    bad.beats[0]!.end = -1;
    expect(beatsSchema.safeParse(bad).success).toBe(false);
  });
  it("rejects overlapping beats", () => {
    const bad = structuredClone(beats);
    bad.beats[1]!.start = 1;
    expect(beatsSchema.safeParse(bad).success).toBe(false);
  });
  it("rejects an unknown schema version", () => {
    expect(beatsSchema.safeParse({ ...beats, schema: 2 }).success).toBe(false);
  });
});

describe("scriptSchema", () => {
  it("accepts a valid script", () => expect(scriptSchema.safeParse(script).success).toBe(true));
  it("rejects a clip pointing at a missing line", () => {
    const bad = structuredClone(script);
    bad.clips[0]!.lineIds = ["nope"];
    expect(scriptSchema.safeParse(bad).success).toBe(false);
  });
  it("rejects a line by an unlisted character", () => {
    const bad = structuredClone(script);
    bad.lines[0]!.character = "ghost";
    expect(scriptSchema.safeParse(bad).success).toBe(false);
  });
  it("rejects duplicate clip slots", () => {
    const bad = structuredClone(script);
    bad.clips[1]!.slot = "G1";
    expect(scriptSchema.safeParse(bad).success).toBe(false);
  });
  it("rejects a line with no text", () => {
    const bad = structuredClone(script);
    bad.lines[1]!.text = {} as never;
    expect(scriptSchema.safeParse(bad).success).toBe(false);
  });
  it("rejects an absolute reference path", () => {
    const bad = structuredClone(script);
    bad.clips[0]!.references[0]!.image = "/Users/x/naveed.jpg";
    expect(scriptSchema.safeParse(bad).success).toBe(false);
  });
});

describe("timelineSchema", () => {
  it("accepts a valid timeline", () => expect(timelineSchema.safeParse(timeline).success).toBe(true));
  it("rejects speed above 1.3", () => {
    const bad = structuredClone(timeline);
    bad.pieces[0]!.speed = 1.5;
    expect(timelineSchema.safeParse(bad).success).toBe(false);
  });
  it("requires clipSlot on clip pieces", () => {
    const bad = structuredClone(timeline) as any;
    delete bad.pieces[0].clipSlot;
    expect(timelineSchema.safeParse(bad).success).toBe(false);
  });
  it("rejects captions that end before they start", () => {
    const bad = structuredClone(timeline);
    bad.captions[0]!.end = 0;
    expect(timelineSchema.safeParse(bad).success).toBe(false);
  });
});
