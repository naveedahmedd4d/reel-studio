import { describe, expect, it } from "vitest";
import { buildGraph, captionStyleFor, CAPTION_STYLE } from "../src/build/graph";
import { clipWarnings } from "../src/clips/probe";
import { aspectOf, outputSize, settingsForFormat } from "../src/format";
import { MANUAL_SCRIPT_EXAMPLE, formatManualScript, parseManualScript } from "../src/script/manual";
import { promptForCopy } from "../src/script/cards";
import { buildStoryScriptPrompt } from "../src/story/prompt";
import { parseJob } from "../src/jobs/logic";
import type { Timeline } from "../src/schemas";

describe("outputSize / aspectOf", () => {
  it("gives tall and wide sizes for the final video and the quick preview", () => {
    expect(outputSize("9:16", "final")).toEqual([1080, 1920]);
    expect(outputSize("9:16", "preview")).toEqual([540, 960]);
    expect(outputSize("16:9", "final")).toEqual([1920, 1080]);
    expect(outputSize("16:9", "preview")).toEqual([960, 540]);
  });

  it("treats a missing format as 9:16, so older reels build as before", () => {
    expect(outputSize(undefined, "final")).toEqual([1080, 1920]);
    expect(aspectOf(undefined)).toBeCloseTo(9 / 16);
    expect(aspectOf("16:9")).toBeCloseTo(16 / 9);
  });
});

describe("settingsForFormat", () => {
  const settings = [{ label: "Model", value: "Grok" }, { label: "Aspect ratio", value: "9:16" }, { label: "Length", value: "6s" }];

  it("sets the aspect ratio line to the reel's format and leaves the others alone", () => {
    expect(settingsForFormat(settings, "16:9")).toEqual([{ label: "Model", value: "Grok" }, { label: "Aspect ratio", value: "16:9" }, { label: "Length", value: "6s" }]);
  });

  it("does not change anything for 9:16, or when the site has no such setting, and does not mutate", () => {
    expect(settingsForFormat(settings, "9:16")).toEqual(settings);
    const none = [{ label: "Model", value: "x" }];
    expect(settingsForFormat(none, "16:9")).toEqual(none);
    expect(settings[1]!.value).toBe("9:16");
  });
});

describe("clipWarnings with a format", () => {
  const wide = { width: 1920, height: 1080, durationSec: 6, hasAudio: true };
  const tall = { width: 720, height: 1280, durationSec: 6, hasAudio: true };

  it("expects a wide clip for a wide reel and a tall one for a tall reel", () => {
    expect(clipWarnings(wide, [[0, 1]], "16:9")).not.toContain("wrong_shape");
    expect(clipWarnings(tall, [[0, 1]], "9:16")).not.toContain("wrong_shape");
    expect(clipWarnings(tall, [[0, 1]], "16:9")).toContain("wrong_shape");
    expect(clipWarnings(wide, [[0, 1]], "9:16")).toContain("wrong_shape");
  });

  it("defaults to 9:16", () => expect(clipWarnings(wide, [[0, 1]])).toContain("wrong_shape"));
});

describe("promptForCopy with a format", () => {
  const line = { language: "en" as const, text: { en: "Hello" }, motion: "waves" };

  it("asks for vertical 9:16 by default", () => expect(promptForCopy(undefined, line, 0)).toMatch(/Vertical 9:16/));

  it("asks for horizontal 16:9 for a wide reel", () => {
    const p = promptForCopy(undefined, line, 0, "16:9");
    expect(p).toMatch(/Horizontal 16:9/);
    expect(p).not.toMatch(/9:16/);
  });

  it("rewrites a writer's 'vertical 9:16' for a wide reel", () => {
    const p = promptForCopy("A boy walks. Vertical 9:16, cinematic.", line, 0, "16:9");
    expect(p).not.toMatch(/9:16/);
    expect(p).toMatch(/horizontal 16:9/i);
  });
});

describe("buildGraph and captions by format", () => {
  const timeline: Timeline = { schema: 1, lang: "en", durationSec: 2, audioSource: "clip_voice", pieces: [{ id: "p1", kind: "clip", clipSlot: "G1", srcStart: 0, srcEnd: 2, at: 0, speed: 1 }], captions: [] };

  it("renders wide at 1920x1080 and its preview at 960x540", () => {
    expect(buildGraph({ ...timeline, format: "16:9" }, { G1: "/g1.mp4" }, "final").filter).toContain("scale=1920:1080");
    expect(buildGraph({ ...timeline, format: "16:9" }, { G1: "/g1.mp4" }, "preview").filter).toContain("scale=960:540");
  });

  it("still renders a timeline with no format as 1080x1920", () => {
    expect(buildGraph(timeline, { G1: "/g1.mp4" }, "final").filter).toContain("scale=1080:1920");
  });

  it("uses smaller bottom margins for wide captions, and the old style for tall ones", () => {
    expect(captionStyleFor("9:16")).toBe(CAPTION_STYLE);
    expect(captionStyleFor(undefined)).toBe(CAPTION_STYLE);
    expect(captionStyleFor("16:9")).not.toBe(CAPTION_STYLE);
    expect(captionStyleFor("16:9")).toMatch(/MarginV=\d+/);
  });
});

describe("manual script format header", () => {
  const ctx = { characters: { gendu: {} }, title: "T" };

  it("reads 'format: 16:9' and defaults to no format", () => {
    expect(parseManualScript("format: 16:9\n[gendu]\nen: Hi", ctx).format).toBe("16:9");
    expect(parseManualScript("[gendu]\nen: Hi", ctx).format).toBeUndefined();
  });

  it("refuses a format it does not know, with the line", () => {
    expect(() => parseManualScript("format: square\n[gendu]\nen: Hi", ctx)).toThrow(/line 1.*format/i);
  });

  it("writes the format back out and reads it again", () => {
    const s = parseManualScript("format: 16:9\n[gendu]\nen: Hi", ctx);
    expect(formatManualScript(s)).toContain("format: 16:9");
    expect(parseManualScript(formatManualScript(s), ctx).format).toBe("16:9");
    expect(() => parseManualScript(MANUAL_SCRIPT_EXAMPLE, { characters: { gendu: {}, junaid: {} }, title: "T" })).not.toThrow();
  });
});

describe("story prompt and job with a format", () => {
  const outline = { title: "T", premise: "P", roles: [], beats: [{ id: "s1", summary: "A thing happens." }] };
  const base = { outline, characters: ["gendu"], language: "en" as const, changeLevel: "medium" as const, lineCount: 6 };

  it("tells the writer which shape the video prompts are for", () => {
    expect(buildStoryScriptPrompt({ ...base, format: "16:9" })).toMatch(/horizontal 16:9/i);
    expect(buildStoryScriptPrompt(base)).toMatch(/vertical 9:16/i);
  });

  it("accepts a format on write_story and refuses an unknown one", () => {
    expect(parseJob("write_story", { reelSlug: "r1", format: "16:9" }).payload).toMatchObject({ format: "16:9" });
    expect(() => parseJob("write_story", { reelSlug: "r1", format: "1:1" })).toThrow();
  });
});
