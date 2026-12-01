import { LocalFiles } from "../src/files";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseJob } from "../src/jobs/logic";
import { MAX_TRANSCRIPT_TEXT, readTranscript, saveTranscript } from "../src/transcript/store";
import { chooseSubtitleFile, cleanSubtitles, languagePreference, subtitleArgs } from "../src/transcript/subtitles";
import { normalizeYoutubeUrl } from "../src/transcript/youtube";

const AUTO_VTT = `WEBVTT
Kind: captions
Language: en

00:00:00.160 --> 00:00:02.230 align:start position:0%

Assalamu<00:00:00.640><c> Alaikum</c><00:00:01.040><c> YouTube</c>

00:00:02.230 --> 00:00:02.240 align:start position:0%
Assalamu Alaikum YouTube


00:00:02.240 --> 00:00:04.000 align:start position:0%
Assalamu Alaikum YouTube
Family<00:00:03.100><c> Friends</c>

00:00:04.000 --> 00:00:04.010 align:start position:0%
Family Friends


00:00:04.010 --> 00:00:06.500 align:start position:0%
Family Friends
We're going to get the image for free
`;

describe("cleanSubtitles", () => {
  it("turns rolling YouTube auto-captions into each line once, without timing tags", async () => {
    expect(cleanSubtitles(AUTO_VTT)).toBe("Assalamu Alaikum YouTube Family Friends We're going to get the image for free");
  });

  it("reads SRT with numbered cues", async () => {
    const srt = "1\n00:00:01,000 --> 00:00:03,000\nHello there\n\n2\n00:00:03,500 --> 00:00:05,000\nGeneral Kenobi\n";
    expect(cleanSubtitles(srt)).toBe("Hello there General Kenobi");
  });

  it("drops sound cues and music notes", async () => {
    const vtt = "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n[Music]\n\n00:00:02.000 --> 00:00:04.000\n♪ la la ♪\nReal words here [Applause]\n";
    expect(cleanSubtitles(vtt)).toBe("Real words here");
  });

  it("decodes HTML entities and keeps non-Latin text", async () => {
    const vtt = "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nTom &amp; Jerry &gt; the rest&nbsp;of it\nمیرے پاس ایک آئیڈیا ہے\n";
    expect(cleanSubtitles(vtt)).toBe("Tom & Jerry > the rest of it میرے پاس ایک آئیڈیا ہے");
  });

  it("skips NOTE and STYLE blocks", async () => {
    const vtt = "WEBVTT\n\nNOTE this is a comment\nstill a comment\n\nSTYLE\n::cue { color: red }\n\n00:00:00.000 --> 00:00:01.000\nOnly this\n";
    expect(cleanSubtitles(vtt)).toBe("Only this");
  });

  it("keeps a line that repeats later after something else was said", async () => {
    const vtt = "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nNo\n\n00:00:01.000 --> 00:00:02.000\nWait\n\n00:00:02.000 --> 00:00:03.000\nNo\n";
    expect(cleanSubtitles(vtt)).toBe("No Wait No");
  });

  it("rejoins caption lines into sentences, starting a new line after sentence-ending punctuation", async () => {
    const vtt = "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nAll right, so here we are, in front of the\nelephants.\n\n00:00:02.000 --> 00:00:04.000\nHow are you? I am fine\nthanks!\n";
    expect(cleanSubtitles(vtt)).toBe("All right, so here we are, in front of the elephants.\nHow are you? I am fine thanks!");
  });

  it("treats an ellipsis as a pause, not the end of a sentence", async () => {
    const vtt = "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nthey have really...\n\n00:00:02.000 --> 00:00:04.000\nreally long trunks.\n";
    expect(cleanSubtitles(vtt)).toBe("they have really... really long trunks.");
  });

  it("ends sentences at the Urdu full stop and question mark too", async () => {
    const vtt = "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nمیں ٹھیک ہوں۔\nآپ کیسے ہیں؟\n";
    expect(cleanSubtitles(vtt)).toBe("میں ٹھیک ہوں۔\nآپ کیسے ہیں؟");
  });

  it("breaks long unpunctuated captions into lines you can read and edit", async () => {
    const words = Array.from({ length: 120 }, (_, i) => `word${i}`);
    const vtt = `WEBVTT\n\n${words.map((w, i) => `00:00:${String(i % 60).padStart(2, "0")}.000 --> 00:00:${String(i % 60).padStart(2, "0")}.500\n${w}`).join("\n\n")}\n`;
    const lines = cleanSubtitles(vtt).split("\n");
    expect(lines.length).toBeGreaterThan(3);
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(160);
    expect(lines.join(" ").split(" ")).toEqual(words);
  });

  it("passes plain text through, tidying blank lines and spaces", async () => {
    expect(cleanSubtitles("  first line  \r\n\r\n\r\n second   line \n")).toBe("first line\nsecond line");
  });

  it("returns an empty string for empty input", async () => {
    expect(cleanSubtitles("")).toBe("");
    expect(cleanSubtitles("WEBVTT\n\n")).toBe("");
  });
});

describe("languagePreference", () => {
  it("prefers the reel's language, then close relatives, then English", async () => {
    expect(languagePreference("ur")).toEqual(["ur", "hi", "en"]);
    expect(languagePreference("en")).toEqual(["en"]);
    expect(languagePreference("mixed")).toEqual(["ur", "hi", "en"]);
  });
});

describe("chooseSubtitleFile", () => {
  const files = ["vid.en.vtt", "vid.hi.vtt", "vid.ur.vtt", "vid.info.json", "other.ur.vtt"];

  it("picks the most preferred language that exists, only for this video", async () => {
    expect(chooseSubtitleFile(files, "vid", ["ur", "hi", "en"])).toBe("vid.ur.vtt");
    expect(chooseSubtitleFile(["vid.en.vtt", "vid.hi.vtt"], "vid", ["ur", "hi", "en"])).toBe("vid.hi.vtt");
  });

  it("matches regional and original-language tags", async () => {
    expect(chooseSubtitleFile(["vid.en-orig.vtt"], "vid", ["en"])).toBe("vid.en-orig.vtt");
    expect(chooseSubtitleFile(["vid.ur-PK.vtt"], "vid", ["ur"])).toBe("vid.ur-PK.vtt");
  });

  it("falls back to any caption file when none matches the preference", async () => {
    expect(chooseSubtitleFile(["vid.fr.vtt"], "vid", ["ur", "en"])).toBe("vid.fr.vtt");
  });

  it("returns null when there are no caption files", async () => {
    expect(chooseSubtitleFile(["vid.info.json", "vid.mp4"], "vid", ["en"])).toBeNull();
    expect(chooseSubtitleFile([], "vid", ["en"])).toBeNull();
  });
});

describe("subtitleArgs", () => {
  it("asks only for captions, never the video, and ends options before the url", async () => {
    const a = subtitleArgs("https://www.youtube.com/watch?v=abcdefghijk", "/tmp/out", "vid", ["ur", "hi", "en"], false);
    expect(a).toContain("--skip-download");
    expect(a).toContain("--write-subs");
    expect(a).not.toContain("--write-auto-subs");
    expect(a).toContain("--no-playlist");
    expect(a[a.indexOf("--sub-langs") + 1]).toBe("ur.*,hi.*,en.*");
    expect(a.slice(-2)).toEqual(["--", "https://www.youtube.com/watch?v=abcdefghijk"]);
  });

  it("uses auto-captions for the second pass", async () => {
    const a = subtitleArgs("https://www.youtube.com/watch?v=abcdefghijk", "/tmp/out", "vid", ["en"], true);
    expect(a).toContain("--write-auto-subs");
    expect(a).not.toContain("--write-subs");
  });
});

describe("normalizeYoutubeUrl", () => {
  const id = "dQw4w9WgXcQ";
  const canonical = `https://www.youtube.com/watch?v=${id}`;

  it("accepts the usual YouTube link shapes and returns one canonical form", async () => {
    for (const u of [
      `https://www.youtube.com/watch?v=${id}`,
      `https://youtube.com/watch?v=${id}&t=30s&list=PL1`,
      `https://m.youtube.com/watch?v=${id}`,
      `https://music.youtube.com/watch?v=${id}`,
      `https://youtu.be/${id}?si=abc`,
      `https://www.youtube.com/shorts/${id}`,
      `https://www.youtube.com/live/${id}`,
      `  https://youtu.be/${id}  `,
    ]) expect(normalizeYoutubeUrl(u), u).toBe(canonical);
  });

  it("refuses everything that is not a single YouTube video over https", async () => {
    for (const u of [
      "", "not a url", `http://www.youtube.com/watch?v=${id}`, `file:///etc/passwd`, `javascript:alert(1)`,
      `https://youtube.com.evil.com/watch?v=${id}`, `https://evil.com/watch?v=${id}`, `https://www.youtube.com@evil.com/watch?v=${id}`,
      "https://www.youtube.com/playlist?list=PL123", "https://www.youtube.com/@somechannel", "https://www.youtube.com/watch?v=short",
      `https://www.youtube.com/watch?v=${id}x`, `https://www.instagram.com/reel/abc/`,
    ]) expect(normalizeYoutubeUrl(u), u).toBeNull();
  });
});

describe("saveTranscript / readTranscript", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), "rs-tr-")); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("saves cleaned text under the reel and reads it back with its source", async () => {
    await saveTranscript(new LocalFiles(dir), "my-reel", "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nHello <c>world</c>\n", { kind: "captions", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
    expect(readFileSync(path.join(dir, "projects/my-reel/transcript.txt"), "utf8")).toBe("Hello world\n");
    expect(await readTranscript(new LocalFiles(dir), "my-reel")).toEqual({ text: "Hello world", source: { kind: "captions", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } });
  });

  it("keeps the previous transcript as a backup before replacing it", async () => {
    await saveTranscript(new LocalFiles(dir), "my-reel", "first version", { kind: "pasted" });
    await saveTranscript(new LocalFiles(dir), "my-reel", "second version", { kind: "pasted" });
    expect(readFileSync(path.join(dir, "projects/my-reel/transcript.previous.txt"), "utf8")).toBe("first version\n");
    expect((await readTranscript(new LocalFiles(dir), "my-reel")).text).toBe("second version");
  });

  it("reports nothing yet for a reel without a transcript", async () => {
    expect(await readTranscript(new LocalFiles(dir), "none-yet")).toEqual({ text: "", source: null });
  });

  it("refuses text that is empty after cleaning, and text that is far too long", async () => {
    await expect(saveTranscript(new LocalFiles(dir), "my-reel", "WEBVTT\n\n", { kind: "pasted" })).rejects.toThrow(/empty/i);
    await expect(saveTranscript(new LocalFiles(dir), "my-reel", "a".repeat(MAX_TRANSCRIPT_TEXT + 1), { kind: "pasted" })).rejects.toThrow(/too long/i);
    expect(existsSync(path.join(dir, "projects/my-reel/transcript.txt"))).toBe(false);
  });

  it("refuses a reel name that is not a plain slug", async () => {
    await expect(saveTranscript(new LocalFiles(dir), "../escape", "text", { kind: "pasted" })).rejects.toThrow(/reel name/i);
    await expect(readTranscript(new LocalFiles(dir), "a/b")).rejects.toThrow(/reel name/i);
  });

  it("ignores a damaged source file instead of failing the page", async () => {
    await saveTranscript(new LocalFiles(dir), "my-reel", "text", { kind: "pasted" });
    writeFileSync(path.join(dir, "projects/my-reel/source/source.json"), "{not json");
    expect(await readTranscript(new LocalFiles(dir), "my-reel")).toEqual({ text: "text", source: null });
  });
});

describe("fetch_transcript job", () => {
  const url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

  it("accepts a reel and a link", async () => {
    expect(parseJob("fetch_transcript", { reelSlug: "my-reel", url })).toEqual({ type: "fetch_transcript", payload: { reelSlug: "my-reel", url } });
  });

  it("rejects a missing link, a bad reel name or a non-link", async () => {
    expect(() => parseJob("fetch_transcript", { reelSlug: "my-reel" })).toThrow();
    expect(() => parseJob("fetch_transcript", { reelSlug: "../x", url })).toThrow();
    expect(() => parseJob("fetch_transcript", { reelSlug: "my-reel", url: "not a link" })).toThrow();
  });
});
