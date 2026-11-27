import { describe, expect, it } from "vitest";
import { beatsSchema } from "../src/schemas";
import { parseTranscript, reelLanguage, segmentLanguage, transcriptText, transcriptToBeats } from "../src/analyze/transcript";

const raw = {
  language: "ur", detected_language: "hi", language_probability: 1, duration: 8, model: "small",
  segments: [
    { start: 0, end: 1.4, text: "ساڑے ساتھ بج گئے" },
    { start: 3.08, end: 3.96, text: "آمنا" },
    { start: 4.16, end: 5.56, text: "" },
    { start: 5.84, end: 7.32, text: "Pizza time" },
  ],
};

describe("segmentLanguage", () => {
  it("reads Arabic script as Urdu and Latin as English", () => {
    expect(segmentLanguage("پیزا کا ٹائم ہو گیا")).toBe("ur");
    expect(segmentLanguage("We launch the app tomorrow!")).toBe("en");
  });
  it("returns null when there are no letters", () => expect(segmentLanguage("  ... 123 ")).toBeNull());
  it("uses the majority script for mixed text", () => {
    expect(segmentLanguage("آج میں نے launch کر دیا")).toBe("ur");
  });
});

describe("reelLanguage", () => {
  it("is ur when almost everything is Urdu", () => expect(reelLanguage(["ur", "ur", "ur", "ur", "ur", "ur", "ur", "ur", "ur", "ur", "ur", "en"])).toBe("ur"));
  it("is en when everything is English", () => expect(reelLanguage(["en", "en"])).toBe("en"));
  it("is mixed when both are common", () => expect(reelLanguage(["ur", "en", "ur", "en"])).toBe("mixed"));
  it("falls back to the given default when there is no speech", () => expect(reelLanguage([], "ur")).toBe("ur"));
});

describe("parseTranscript", () => {
  it("accepts the transcribe.py output", () => expect(parseTranscript(raw).segments).toHaveLength(4));
  it("rejects a segment that ends before it starts", () => {
    expect(() => parseTranscript({ ...raw, segments: [{ start: 2, end: 1, text: "x" }] })).toThrow();
  });
});

describe("transcriptToBeats", () => {
  const t = parseTranscript(raw);
  const beats = transcriptToBeats(t, 2.5);
  it("skips empty segments and passes the beats schema", () => {
    expect(beatsSchema.safeParse(beats).success).toBe(true);
    expect(beats.beats.map((b) => b.id)).toEqual(["b1", "b2", "b3"]);
  });
  it("tags each beat with its language and a word budget", () => {
    expect(beats.beats.map((b) => b.language)).toEqual(["ur", "ur", "en"]);
    expect(beats.beats[0]!.wordBudget).toBe(4);
  });
  it("takes the reel language from the transcript", () => expect(beats.language).toBe("mixed"));
  it("never lets beats overlap", () => {
    const tight = parseTranscript({ ...raw, segments: [{ start: 0, end: 2, text: "ab cd" }, { start: 1.5, end: 3, text: "ef gh" }] });
    const b = transcriptToBeats(tight, 2).beats;
    expect(b[1]!.start).toBeGreaterThanOrEqual(b[0]!.end);
  });
});

describe("transcriptText", () => {
  it("joins non-empty segments one per line", () => {
    expect(transcriptText(parseTranscript(raw))).toBe("ساڑے ساتھ بج گئے\nآمنا\nPizza time");
  });
});
