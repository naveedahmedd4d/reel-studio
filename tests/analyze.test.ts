import { describe, expect, it } from "vitest";
import { beatsSchema } from "../src/schemas";
import { chunksFromSilenceLog, chunksToBeats } from "../src/analyze/beats";
import { buildScriptPrompt } from "../src/script/prompt";
import { flagSimilarLines, flagSimilarScript, ngramOverlap } from "../src/script/similarity";

const log = `
[silencedetect @ 0x1] silence_start: 0.7
[silencedetect @ 0x1] silence_end: 1.0 | silence_duration: 0.3
[silencedetect @ 0x1] silence_start: 2.4
[silencedetect @ 0x1] silence_end: 2.8 | silence_duration: 0.4
`;

describe("chunksFromSilenceLog", () => {
  it("turns silences into speech chunks, including leading and trailing speech", () => {
    expect(chunksFromSilenceLog(log, 4)).toEqual([[0, 0.7], [1, 2.4], [2.8, 4]]);
  });
  it("drops tiny blips", () => {
    const l = "silence_start: 0\nsilence_end: 1.0\nsilence_start: 1.05\nsilence_end: 2.0\n";
    expect(chunksFromSilenceLog(l, 2)).toEqual([]);
  });
  it("treats a clip with no silence as one chunk", () => expect(chunksFromSilenceLog("", 3)).toEqual([[0, 3]]));
});

describe("chunksFromSilenceLog fine silences", () => {
  it("finds a short quiet start so the first word is not placed early", () => {
    const l = "silence_start: 0\nsilence_end: 0.2\nsilence_start: 1.5\nsilence_end: 2.0\n";
    expect(chunksFromSilenceLog(l, 4)).toEqual([[0.2, 1.5], [2, 4]]);
  });
  it("merges pauses shorter than a quarter second into one phrase", () => {
    const l = "silence_start: 1.0\nsilence_end: 1.1\nsilence_start: 2.0\nsilence_end: 2.5\n";
    expect(chunksFromSilenceLog(l, 4)).toEqual([[0, 2], [2.5, 4]]);
  });
});

describe("chunksToBeats", () => {
  it("makes ordered speech beats with word budgets from the speaking rate", () => {
    const b = chunksToBeats([[0.5, 2.5], [3, 4]], { durationSec: 5, language: "ur", wordsPerSec: 2.5 });
    expect(beatsSchema.safeParse(b).success).toBe(true);
    expect(b.beats.map((x) => [x.id, x.kind, x.wordBudget])).toEqual([["b1", "speech", 5], ["b2", "speech", 3]]);
  });
  it("never gives a speech beat a budget below one word", () => {
    const b = chunksToBeats([[0, 0.2]], { durationSec: 1, language: "en", wordsPerSec: 2 });
    expect(b.beats[0]!.wordBudget).toBe(1);
  });
});

describe("similarity", () => {
  const original = "kal raat main ne ghar jaa kar sab ko bata diya tha ke aaj kya hua";
  it("scores identical text as 1 and unrelated text as 0", () => {
    expect(ngramOverlap(original, original, 3)).toBe(1);
    expect(ngramOverlap("pizza ka time ho gaya hai dosto", original, 3)).toBe(0);
  });
  it("is case and punctuation insensitive", () => {
    expect(ngramOverlap("Kal raat, main NE ghar jaa kar", original, 3)).toBe(1);
  });
  it("flags only the lines that copy the original", () => {
    const flagged = flagSimilarLines(
      [{ id: "L1", text: "kal raat main ne ghar jaa kar sab ko bata diya" }, { id: "L2", text: "bilkul naya jumla hai yeh" }],
      original, 0.3,
    );
    expect(flagged.map((f) => f.id)).toEqual(["L1"]);
  });
  it("returns 0 for text shorter than the n-gram size", () => expect(ngramOverlap("hi there", original, 3)).toBe(0));
});

describe("flagSimilarScript", () => {
  const original = "ساڑھے سات بج گئے آمنہ لیپ ٹاپ بند کرو";
  it("catches a copied line in Urdu script even when the roman text differs", () => {
    const lines = [
      { id: "L1", text: { ur: "ساڑھے سات بج گئے آمنہ لیپ ٹاپ", roman: "completely different words here" } },
      { id: "L2", text: { ur: "بالکل نئی بات ہے یہ", roman: "bilkul nayi baat" } },
    ];
    expect(flagSimilarScript(lines, original).map((f) => f.id)).toEqual(["L1"]);
  });
  it("reports the highest overlap across the variants", () => {
    const [f] = flagSimilarScript([{ id: "L1", text: { ur: original, roman: "x y z" } }], original);
    expect(f!.overlap).toBe(1);
  });
});

describe("buildScriptPrompt", () => {
  const beats = chunksToBeats([[0.5, 2.5], [3, 4]], { durationSec: 5, language: "ur", wordsPerSec: 2.5 });
  const p = buildScriptPrompt({ beats, characters: ["naveed", "amina"], title: "Test", language: "ur" });
  it("includes every beat with its budget", () => {
    expect(p).toContain("b1");
    expect(p).toContain("5 words");
  });
  it("tells the model to write original dialogue and lists characters", () => {
    expect(p).toMatch(/original/i);
    expect(p).toContain("naveed");
  });
  it("describes the required JSON shape", () => {
    expect(p).toContain('"schema": 1');
    expect(p).toContain('"lines"');
  });
});
