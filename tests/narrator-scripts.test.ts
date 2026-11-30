import { describe, expect, it } from "vitest";
import { parseJob } from "../src/jobs/logic";
import { parseManualScript } from "../src/script/manual";
import { clipCards, promptForCopy } from "../src/script/cards";
import { scriptForCast } from "../src/script/cast";
import { buildStoryScriptPrompt } from "../src/story/prompt";
import type { Script } from "../src/schemas";

const ctx = { characters: { gendu: { image: "Characters/gendu.jpg" } }, title: "T" };

describe("[narrator] in a script you write", () => {
  it("is allowed without being in characters.json, and has no picture", () => {
    const s = parseManualScript("[narrator] (a quiet village at dawn)\nen: Once upon a time.\n\n[gendu]\nen: Hello", ctx);
    expect(s.characters).toEqual(["narrator", "gendu"]);
    expect(s.clips[0]?.references).toEqual([]);
    expect(s.clips[1]?.references).toHaveLength(1);
  });

  it("is named among the known characters when another name is wrong", () => {
    expect(() => parseManualScript("[zed]\nen: Hi", ctx)).toThrow(/known:.*narrator/);
  });

  it("needs Roman Urdu with Urdu script, like any other speaker", () => {
    expect(() => parseManualScript("[narrator]\nur: ایک دن", ctx)).toThrow(/roman/i);
  });
});

describe("clip prompts for a narrated scene", () => {
  const line = { language: "en" as const, text: { en: "Once upon a time." }, motion: "A quiet village at dawn" };

  it("describe only the scene: no one speaks, so no spoken words are added", () => {
    const p = promptForCopy("A quiet village at dawn, mist over the roofs.", line, 0, undefined, { narrator: true });
    expect(p).toMatch(/no one speaks/i);
    expect(p).not.toContain("Once upon a time");
    expect(p).not.toMatch(/The character says/);
    expect(p).toMatch(/9:16/);
  });

  it("build a scene prompt from the motion when the writer gave none", () => {
    expect(promptForCopy(undefined, line, 0, "16:9", { narrator: true })).toMatch(/quiet village at dawn.*no one speaks.*horizontal 16:9/is);
  });

  it("leave ordinary spoken scenes as they were", () => {
    expect(promptForCopy(undefined, line, 0)).toMatch(/The character says: "Once upon a time\."/);
  });

  it("are chosen by the card for a narrator line", () => {
    const script: Script = {
      schema: 1, title: "T", language: "en", characters: ["narrator", "gendu"],
      lines: [{ id: "L1", character: "narrator", language: "en", text: { en: "Once upon a time." }, motion: "A quiet village" }, { id: "L2", character: "gendu", language: "en", text: { en: "Hi" }, motion: "waves" }],
      clips: [{ slot: "G1", lineIds: ["L1"], references: [] }, { slot: "G2", lineIds: ["L2"], references: [] }],
    };
    const cards = clipCards(script, { characterImages: { gendu: "Characters/gendu.jpg" }, status: {} });
    expect(cards[0]?.prompt).toMatch(/no one speaks/i);
    expect(cards[1]?.prompt).toMatch(/The character says/);
  });
});

describe("story mode with a narrator", () => {
  const outline = { title: "T", premise: "P", roles: [], beats: [{ id: "s1", summary: "A thing happens." }] };
  const base = { outline, characters: ["gendu"], language: "en" as const, changeLevel: "medium" as const, lineCount: 8 };

  it("asks for narrator lines only when you want them", () => {
    expect(buildStoryScriptPrompt({ ...base, narrator: true })).toMatch(/narrator.*spoken over the picture/is);
    expect(buildStoryScriptPrompt(base)).not.toMatch(/narrator/i);
  });

  it("lets the narrator speak when allowed, and rejects it otherwise", () => {
    const script = { schema: 1, title: "T", language: "en", characters: ["narrator"], lines: [{ id: "L1", character: "narrator", language: "en", text: { en: "x" }, motion: "" }], clips: [] };
    expect(scriptForCast(["gendu", "narrator"]).safeParse(script).success).toBe(true);
    expect(scriptForCast(["gendu"]).safeParse(script).success).toBe(false);
  });

  it("is an option on write_story", () => {
    expect(parseJob("write_story", { reelSlug: "r1", narrator: true }).payload).toMatchObject({ narrator: true });
    expect(() => parseJob("write_story", { reelSlug: "r1", narrator: "yes" })).toThrow();
  });
});
