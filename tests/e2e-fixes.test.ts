import { describe, expect, it } from "vitest";
import { timelineNotes } from "../src/align/notes";
import { autoAssign, explainUnassigned } from "../src/clips/assign";
import { narratorWordLimit } from "../src/narration/lines";
import { scriptForCast } from "../src/script/cast";
import { buildStoryScriptPrompt } from "../src/story/prompt";

describe("narratorWordLimit", () => {
  it("allows about as many words as fit in a clip, after the lead-in and pause", () => {
    expect(narratorWordLimit(6)).toBe(15);
    expect(narratorWordLimit(10)).toBe(27);
  });

  it("never goes below a few words, even for a very short clip", () => {
    expect(narratorWordLimit(3)).toBe(6);
    expect(narratorWordLimit(0)).toBe(6);
  });
});

describe("story prompt: narrator line length", () => {
  const outline = { title: "T", premise: "P", roles: [], beats: [{ id: "s1", summary: "A thing happens." }] };
  const base = { outline, characters: ["gendu"], language: "en" as const, changeLevel: "medium" as const, lineCount: 6, narrator: true };

  it("tells the writer how many words a narrator line may have, for a 6 second clip by default", () => {
    expect(buildStoryScriptPrompt(base)).toMatch(/at most 15 words/);
  });

  it("follows the clip length when it is known", () => {
    expect(buildStoryScriptPrompt({ ...base, clipSeconds: 10 })).toMatch(/at most 27 words/);
  });

  it("says nothing about it when there is no narrator", () => {
    expect(buildStoryScriptPrompt({ ...base, narrator: false })).not.toMatch(/at most \d+ words/);
  });
});

describe("scriptForCast with a narrator word limit", () => {
  const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
  const script = (narratorWords: number, otherWords: number) => ({
    schema: 1, title: "T", language: "en", characters: ["narrator", "gendu"],
    lines: [
      { id: "L1", character: "narrator", language: "en", text: { en: words(narratorWords) }, motion: "" },
      { id: "L2", character: "gendu", language: "en", text: { en: words(otherWords) }, motion: "" },
    ],
    clips: [],
  });
  const schema = scriptForCast(["gendu", "narrator"], { maxNarratorWords: 20 });

  it("accepts a narrator line within the limit", () => expect(schema.safeParse(script(18, 40)).success).toBe(true));

  it("rejects a longer one, naming the line, its length and the limit so the writer can shorten it", () => {
    const r = schema.safeParse(script(30, 5));
    expect(r.success).toBe(false);
    const msg = JSON.stringify(r.error?.issues);
    expect(msg).toMatch(/L1/);
    expect(msg).toMatch(/30 words/);
    expect(msg).toMatch(/20/);
  });

  it("does not limit what other characters say", () => expect(schema.safeParse(script(5, 80)).success).toBe(true));

  it("has no limit unless one is given", () => expect(scriptForCast(["gendu", "narrator"]).safeParse(script(90, 5)).success).toBe(true));
});

describe("explainUnassigned", () => {
  const f = (name: string, t = 0) => ({ name, lastModified: t });
  const slots = ["G1", "G2", "G3"];

  it("is silent when every file has a scene", () => {
    expect(explainUnassigned(autoAssign([f("a.mp4", 1)], slots, []), slots, [])).toBeNull();
  });

  it("explains that nothing was matched because every scene already has a clip", () => {
    const list = autoAssign([f("x.mp4", 1), f("y.mp4", 2)], slots, ["G1", "G2", "G3"]);
    const msg = explainUnassigned(list, slots, ["G1", "G2", "G3"]);
    expect(msg).toMatch(/already has a clip/i);
    expect(msg).toMatch(/2 files/);
    expect(msg).toMatch(/choose a scene/i);
  });

  it("explains it when there are more files than empty scenes", () => {
    const list = autoAssign([f("a.mp4", 1), f("b.mp4", 2), f("c.mp4", 3)], ["G1", "G2"], []);
    const msg = explainUnassigned(list, ["G1", "G2"], []);
    expect(msg).toMatch(/1 file has no scene/i);
    expect(msg).toMatch(/more files than empty scenes/i);
  });
});

describe("timelineNotes", () => {
  const report = [
    { slot: "G1", warnings: ["clip_has_speech_under_narration", "clip_shorter_than_narration"] },
    { slot: "G2", warnings: [] },
    { slot: "G3", warnings: ["no_speech"] },
    { slot: "G4", warnings: ["something_new"] },
  ];

  it("turns warnings into plain sentences that name the clip and say what to do", () => {
    const notes = timelineNotes(report);
    expect(notes[0]).toMatch(/^G1:.*own speech.*narrator/i);
    expect(notes[1]).toMatch(/^G1:.*shorter than the narration.*slowed/i);
    expect(notes[2]).toMatch(/^G3:.*no speech/i);
  });

  it("skips clips with no warnings, and shows an unknown code as it is", () => {
    const notes = timelineNotes(report);
    expect(notes.some((n) => n.startsWith("G2"))).toBe(false);
    expect(notes.at(-1)).toBe("G4: something_new");
  });

  it("gives nothing when there is no report", () => {
    expect(timelineNotes(undefined)).toEqual([]);
    expect(timelineNotes([])).toEqual([]);
  });

  it("does not repeat a note", () => {
    expect(timelineNotes([{ slot: "G1", warnings: ["no_speech", "no_speech"] }])).toHaveLength(1);
  });
});

import { clipSecondsFromSite } from "../src/lib/clip-site";

describe("clipSecondsFromSite", () => {
  const site = (settings: { label: string; value: string }[]) => ({ name: "S", url: "https://x.test", settings, instructions: "", dailyLimit: "", models: "", time: "" });

  it("reads the clip length you set for your video site", () => {
    expect(clipSecondsFromSite(site([{ label: "Length", value: "10s" }]))).toBe(10);
    expect(clipSecondsFromSite(site([{ label: "Duration", value: "8 seconds" }]))).toBe(8);
    expect(clipSecondsFromSite(site([{ label: "Length", value: "6.5s" }]))).toBe(6.5);
  });

  it("falls back to 6 seconds when there is no usable length", () => {
    expect(clipSecondsFromSite(site([]))).toBe(6);
    expect(clipSecondsFromSite(site([{ label: "Length", value: "auto" }]))).toBe(6);
    expect(clipSecondsFromSite(site([{ label: "Length", value: "0s" }]))).toBe(6);
  });
});
