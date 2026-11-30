import { describe, expect, it } from "vitest";
import { MANUAL_SCRIPT_EXAMPLE, ManualScriptError, formatManualScript, parseManualScript } from "../src/script/manual";
import { scriptSchema } from "../src/schemas";

const characters = {
  gendu: { image: "Characters/gendu.jpg" },
  junaid: { image: "Characters/junaid.jpg" },
  naveed: {},
};
const ctx = { characters, title: "Fallback title" };

const parse = (text: string) => parseManualScript(text, ctx);
const issuesOf = (text: string) => {
  try { parse(text); } catch (e) { return e instanceof ManualScriptError ? e.issues : (() => { throw e; })(); }
  throw new Error("expected an error");
};

describe("parseManualScript", () => {
  it("turns speaker blocks into lines, one clip per line, validated by the script schema", () => {
    const s = parse(`
title: The Deadline
[gendu] (leans in with a grin)
en: Guys, I have a genius idea.

[junaid]
en: Tomorrow? We have not fixed the bug!
`);
    expect(() => scriptSchema.parse(s)).not.toThrow();
    expect(s.title).toBe("The Deadline");
    expect(s.characters).toEqual(["gendu", "junaid"]);
    expect(s.lines.map((l) => [l.id, l.character, l.language])).toEqual([["L1", "gendu", "en"], ["L2", "junaid", "en"]]);
    expect(s.lines[0]?.motion).toBe("leans in with a grin");
    expect(s.clips.map((c) => [c.slot, c.lineIds])).toEqual([["G1", ["L1"]], ["G2", ["L2"]]]);
    expect(s.language).toBe("en");
  });

  it("keeps Urdu, Roman Urdu and English together on one line", () => {
    const s = parse("[gendu]\nur: دوستو، ایک آئیڈیا ہے\nroman: Dosto, ek idea hai\nen: Friends, I have an idea");
    expect(s.lines[0]).toMatchObject({ language: "ur", text: { ur: "دوستو، ایک آئیڈیا ہے", roman: "Dosto, ek idea hai", en: "Friends, I have an idea" } });
    expect(s.language).toBe("ur");
  });

  it("calls the reel mixed when it has both English-only and Urdu lines", () => {
    const s = parse("[gendu]\nen: Hello\n\n[junaid]\nur: سلام\nroman: Salam");
    expect(s.language).toBe("mixed");
  });

  it("honours a language header and a motion field", () => {
    const s = parse("language: mixed\n[gendu]\nmotion: waves both hands\nen: Hi");
    expect(s.language).toBe("mixed");
    expect(s.lines[0]?.motion).toBe("waves both hands");
  });

  it("uses the fallback title when there is no title line", () => {
    expect(parse("[gendu]\nen: Hi").title).toBe("Fallback title");
  });

  it("ignores comments and blank lines, accepts Windows line endings and any letter case", () => {
    const s = parse("# my notes\r\n\r\n[Gendu]\r\nEN: Hi there\r\n# another note\r\n");
    expect(s.lines).toHaveLength(1);
    expect(s.lines[0]?.character).toBe("gendu");
  });

  it("joins indented continuation lines onto the field above", () => {
    const s = parse("[gendu]\nen: First part of the sentence\n    and the rest of it");
    expect(s.lines[0]?.text.en).toBe("First part of the sentence and the rest of it");
  });

  it("adds each speaker's photo as the clip reference when it has one", () => {
    const s = parse("[gendu]\nen: Hi\n\n[naveed]\nen: Hello");
    expect(s.clips[0]?.references).toEqual([{ character: "gendu", image: "Characters/gendu.jpg" }]);
    expect(s.clips[1]?.references).toEqual([]);
  });

  it("lets the same character speak several times", () => {
    const s = parse("[gendu]\nen: One\n[junaid]\nen: Two\n[gendu]\nen: Three");
    expect(s.characters).toEqual(["gendu", "junaid"]);
    expect(s.lines.map((l) => l.id)).toEqual(["L1", "L2", "L3"]);
  });

  it("ships an example that parses", () => {
    expect(() => parse(MANUAL_SCRIPT_EXAMPLE)).not.toThrow();
  });
});

describe("parseManualScript errors", () => {
  it("names the line of an unknown character", () => {
    expect(issuesOf("[gendu]\nen: Hi\n\n[zed]\nen: Who am I")).toEqual([
      { line: 4, message: expect.stringMatching(/unknown character 'zed'.*gendu.*junaid.*naveed/s) },
    ]);
  });

  it("flags a speaker with no text", () => {
    expect(issuesOf("[gendu]\n[junaid]\nen: Hi")).toEqual([{ line: 1, message: expect.stringMatching(/gendu.*no text/i) }]);
  });

  it("asks for Roman Urdu whenever Urdu script is given, because captions use it", () => {
    expect(issuesOf("[gendu]\nur: سلام")).toEqual([{ line: 1, message: expect.stringMatching(/roman/i) }]);
  });

  it("flags text that appears before any speaker", () => {
    expect(issuesOf("en: Hello")).toEqual([{ line: 1, message: expect.stringMatching(/before any \[speaker\]/i) }]);
  });

  it("flags a line it cannot read", () => {
    expect(issuesOf("[gendu]\nen: Hi\nwhat is this")).toEqual([{ line: 3, message: expect.stringMatching(/not understand/i) }]);
  });

  it("flags an empty field", () => {
    expect(issuesOf("[gendu]\nen:")).toEqual([{ line: 2, message: expect.stringMatching(/empty/i) }]);
  });

  it("flags a bad language header", () => {
    expect(issuesOf("language: french\n[gendu]\nen: Hi")).toEqual([{ line: 1, message: expect.stringMatching(/language.*ur.*en.*mixed/i) }]);
  });

  it("reports every problem at once, in line order", () => {
    const issues = issuesOf("[zed]\nen: Hi\n[gendu]\nur: سلام\n[junaid]");
    expect(issues.map((i) => i.line)).toEqual([1, 3, 5]);
  });

  it("rejects an empty script", () => {
    expect(issuesOf("   \n# only a comment")).toEqual([{ line: 1, message: expect.stringMatching(/no lines/i) }]);
  });

  it("rejects scripts that are far too big", () => {
    expect(() => parse(`[gendu]\nen: ${"a".repeat(30_000)}`)).toThrow(/too long/i);
    const many = Array.from({ length: 201 }, () => "[gendu]\nen: Hi").join("\n");
    expect(() => parse(many)).toThrow(/too many/i);
  });

  it("puts every issue into the error message, so an API can show it as one string", () => {
    try { parse("[zed]\nen: Hi\n[junaid]"); } catch (e) {
      expect((e as Error).message).toMatch(/line 1:.*line 3:/s);
      return;
    }
    throw new Error("expected an error");
  });
});

describe("formatManualScript", () => {
  it("writes a script back as text that parses to the same lines (so you can edit a written script by hand)", () => {
    const original = parse(MANUAL_SCRIPT_EXAMPLE);
    const again = parse(formatManualScript(original));
    expect(again.title).toBe(original.title);
    expect(again.language).toBe(original.language);
    expect(again.lines).toEqual(original.lines);
    expect(again.clips).toEqual(original.clips);
  });

  it("keeps every written form and the motion of a line", () => {
    const text = formatManualScript(parse("[gendu] (waves)\nur: سلام\nroman: Salam\nen: Hello"));
    expect(text).toContain("[gendu] (waves)");
    expect(text).toMatch(/ur: سلام/);
    expect(text).toMatch(/roman: Salam/);
    expect(text).toMatch(/en: Hello/);
  });

  it("flattens line breaks inside a line so the text stays parseable", () => {
    const s = parse("[gendu]\nen: one");
    s.lines[0]!.text.en = "two\nthree";
    expect(parse(formatManualScript(s)).lines[0]?.text.en).toBe("two three");
  });
});
