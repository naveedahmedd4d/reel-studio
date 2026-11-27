import { describe, expect, it } from "vitest";
import { CLIP_SETTINGS, allPromptsText, clipCards, promptForCopy } from "../src/script/cards";
import type { Script } from "../src/schemas";

const ur = { ur: "سلام دوستو", roman: "salam dosto", en: "hi friends" };
const line = (language: "ur" | "en", text: object, motion = "waves") => ({ language, text, motion }) as never;

describe("promptForCopy", () => {
  it("adds the reference mention when pictures are attached and the prompt does not name them", () => {
    expect(promptForCopy("He waves.", line("en", { en: "hi" }), 1)).toMatch(/^Use @image1 as the character/);
  });
  it("leaves it alone when the prompt already says @image1", () => {
    expect(promptForCopy("@image1 waves. Vertical 9:16. Says: hi", line("en", { en: "hi" }), 1)).toBe("@image1 waves. Vertical 9:16. Says: hi");
  });
  it("adds Urdu script and Roman Urdu dialogue when the prompt lacks them", () => {
    const p = promptForCopy("He waves at the camera. Vertical 9:16.", line("ur", ur), 0);
    expect(p).toContain("سلام دوستو");
    expect(p).toContain("salam dosto");
  });
  it("does not repeat dialogue the prompt already has", () => {
    const p = promptForCopy('He says "salam dosto". Vertical 9:16.', line("ur", ur), 0);
    expect(p.match(/salam dosto/g)).toHaveLength(1);
  });
  it("adds the spoken English line for English clips", () => {
    expect(promptForCopy("Waves. Vertical 9:16.", line("en", { en: "Hello there" }), 0)).toContain('"Hello there"');
  });
  it("says 9:16 when the prompt does not", () => expect(promptForCopy("Waves.", line("en", { en: "hi" }), 0)).toMatch(/9:16/));
  it("writes a whole prompt from the motion when there is none", () => {
    const p = promptForCopy(undefined, line("en", { en: "Hello" }, "He grins and waves."), 0);
    expect(p).toContain("He grins and waves.");
    expect(p).toContain("Hello");
    expect(p).toMatch(/No text, no subtitles/);
  });
});

const script: Script = {
  schema: 1, title: "T", language: "ur", characters: ["naveed", "amina"],
  lines: [
    { id: "L1", character: "naveed", language: "ur", text: ur, motion: "waves" },
    { id: "L2", character: "amina", language: "ur", text: { roman: "kya haal", ur: "کیا حال" }, motion: "nods" },
  ],
  clips: [
    { slot: "G1", lineIds: ["L1"], prompt: "Naveed waves.", references: [{ character: "naveed", image: "Characters/naveed.jpg" }] },
    { slot: "G2", lineIds: ["L2"], references: [] },
  ],
};
const images = { naveed: "Characters/naveed.jpg", amina: "Characters/amina.jpg" };

describe("clipCards", () => {
  const cards = clipCards(script, { characterImages: images, status: { G1: "ready" } });
  it("makes one card per clip in order, with the file name to save as", () => {
    expect(cards.map((c) => [c.slot, c.saveAs])).toEqual([["G1", "G1.mp4"], ["G2", "G2.mp4"]]);
  });
  it("numbers the reference pictures in upload order", () => {
    expect(cards[0]!.references).toEqual([{ n: 1, label: "@image1", character: "naveed", key: "Characters/naveed.jpg", fileName: "naveed.jpg" }]);
  });
  it("falls back to the speaking character's picture when the script lists none", () => {
    expect(cards[1]!.references.map((r) => r.key)).toEqual(["Characters/amina.jpg"]);
  });
  it("carries status and the spoken line", () => {
    expect(cards[0]!.status).toBe("ready");
    expect(cards[1]!.status).toBe("missing");
    expect(cards[0]!.line.roman).toBe("salam dosto");
  });
  it("gives a final prompt that mentions the pictures and the dialogue", () => {
    expect(cards[0]!.prompt).toContain("@image1");
    expect(cards[1]!.prompt).toContain("kya haal");
  });
});

describe("allPromptsText", () => {
  it("lists every clip with its file name", () => {
    const text = allPromptsText(clipCards(script, { characterImages: images, status: {} }));
    expect(text).toContain("G1 (save as G1.mp4)");
    expect(text).toContain("G2 (save as G2.mp4)");
  });
});

describe("CLIP_SETTINGS", () => {
  it("matches the VidoGrid checklist", () => {
    expect(CLIP_SETTINGS.map((s) => `${s.label}: ${s.value}`)).toEqual(["Model: Grok Imagine Video 1.5", "Aspect ratio: 9:16", "Resolution: 720p", "Length: 6s", "Audio: On"]);
  });
});
