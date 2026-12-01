import { LocalFiles } from "../src/files";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NARRATOR, isNarratorLine, missingNarration, narrationFor, narrationKey, narratorLines, textHash, ttsArgs, voiceFor } from "../src/narration/lines";
import { readNarrations, readManifest, writeManifest, type Manifest } from "../src/narration/manifest";
import type { Script } from "../src/schemas";

const script: Script = {
  schema: 1, title: "T", language: "mixed", characters: ["gendu", "narrator"],
  lines: [
    { id: "L1", character: "narrator", language: "en", text: { en: "Once upon a time." }, motion: "" },
    { id: "L2", character: "gendu", language: "en", text: { en: "Hello" }, motion: "" },
    { id: "L3", character: "narrator", language: "ur", text: { ur: "ایک دن", roman: "Ek din", en: "One day" }, motion: "" },
    { id: "L4", character: "narrator", language: "ur", text: { roman: "Sirf roman", en: "Only roman" }, motion: "" },
  ],
  clips: [],
};

describe("narrator lines", () => {
  it("knows the narrator by name", async () => {
    expect(NARRATOR).toBe("narrator");
    expect(isNarratorLine(script.lines[0]!)).toBe(true);
    expect(isNarratorLine(script.lines[1]!)).toBe(false);
  });

  it("lists only the narrator's lines, in order", async () => {
    expect(narratorLines(script).map((l) => l.id)).toEqual(["L1", "L3", "L4"]);
  });
});

describe("narrationFor", () => {
  it("reads English lines in English and Urdu lines from the Urdu script", async () => {
    expect(narrationFor(script.lines[0]!)).toEqual({ lang: "en", text: "Once upon a time." });
    expect(narrationFor(script.lines[2]!)).toEqual({ lang: "ur", text: "ایک دن" });
  });

  it("refuses an Urdu line that has no Urdu script, saying which line", async () => {
    expect(() => narrationFor(script.lines[3]!)).toThrow(/L4.*Urdu/i);
  });

  it("refuses an English line with no English text", async () => {
    expect(() => narrationFor({ id: "L9", character: "narrator", language: "en", text: { roman: "x" }, motion: "" })).toThrow(/L9.*English/i);
  });
});

describe("voiceFor", () => {
  it("uses a calm default voice per language", async () => {
    expect(voiceFor({}, "en")).toEqual({ voice: "en-US-AndrewNeural", rate: "-5%", pitch: "+0Hz" });
    expect(voiceFor({}, "ur").voice).toBe("ur-PK-AsadNeural");
  });

  it("takes the voice from the narrator entry in characters.json, keeping defaults for what it leaves out", async () => {
    const book = { narrator: { voices: { en: { voice: "en-GB-RyanNeural", rate: "+10%" } } } };
    expect(voiceFor(book, "en")).toEqual({ voice: "en-GB-RyanNeural", rate: "+10%", pitch: "+0Hz" });
    expect(voiceFor(book, "ur").voice).toBe("ur-PK-AsadNeural");
  });

  it("ignores a voice that is not a plain name, so nothing odd reaches the command line", async () => {
    expect(voiceFor({ narrator: { voices: { en: { voice: "--evil; rm -rf" } } } }, "en").voice).toBe("en-US-AndrewNeural");
    expect(voiceFor({ narrator: { voices: { en: { rate: "fast" } } } }, "en").rate).toBe("-5%");
  });
});

describe("narrationKey / textHash", () => {
  it("keeps a line's voice inside the reel's voice folder", async () => {
    expect(narrationKey("my-reel", "L3")).toBe("projects/my-reel/voice/L3.mp3");
  });

  it("changes when the words or the voice change, and not otherwise", async () => {
    const v = voiceFor({}, "en");
    expect(textHash("hello", v)).toBe(textHash("hello", v));
    expect(textHash("hello", v)).not.toBe(textHash("hello!", v));
    expect(textHash("hello", v)).not.toBe(textHash("hello", { ...v, voice: "x-y-Neural" }));
  });
});

describe("ttsArgs", () => {
  it("passes the text as a file and keeps each value its own argument", async () => {
    const a = ttsArgs({ voice: "en-US-AndrewNeural", rate: "-5%", pitch: "+0Hz", textFile: "/t/in.txt", out: "/t/out.mp3" });
    expect(a).toEqual(["--voice", "en-US-AndrewNeural", "--rate=-5%", "--pitch=+0Hz", "--text-file", "/t/in.txt", "--out", "/t/out.mp3"]);
  });
});

describe("missingNarration", () => {
  const manifest: Manifest = { version: 1, items: { L1: { id: "v-L1", key: "projects/r/voice/L1.mp3", durationSec: 3, hash: "h" } } };

  it("lists the narrator lines of ready clips that have no voice yet", async () => {
    const s: Script = { ...script, clips: [{ slot: "G1", lineIds: ["L1"], references: [] }, { slot: "G3", lineIds: ["L3"], references: [] }, { slot: "G2", lineIds: ["L2"], references: [] }] };
    expect(missingNarration(s, manifest, ["G1", "G2", "G3"])).toEqual(["L3"]);
  });

  it("ignores clips that are not ready, and is empty when nothing is narrated", async () => {
    const s: Script = { ...script, clips: [{ slot: "G3", lineIds: ["L3"], references: [] }] };
    expect(missingNarration(s, manifest, [])).toEqual([]);
    expect(missingNarration({ ...script, lines: [script.lines[1]!], clips: [] }, manifest, ["G1"])).toEqual([]);
  });
});

describe("manifest on disk", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), "rs-narr-")); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("starts empty, saves, and reads back", async () => {
    expect(await readManifest(new LocalFiles(dir), "r1")).toEqual({ version: 1, items: {} });
    const m: Manifest = { version: 1, items: { L1: { id: "v-L1", key: "projects/r1/voice/L1.mp3", durationSec: 2.5, hash: "abc" } } };
    await writeManifest(new LocalFiles(dir), "r1", m);
    expect(await readManifest(new LocalFiles(dir), "r1")).toEqual(m);
  });

  it("gives align the id, file and length for each line", async () => {
    await writeManifest(new LocalFiles(dir), "r1", { version: 1, items: { L1: { id: "v-L1", key: "projects/r1/voice/L1.mp3", durationSec: 2.5, hash: "abc" } } });
    expect(await readNarrations(new LocalFiles(dir), "r1")).toEqual({ L1: { id: "v-L1", key: "projects/r1/voice/L1.mp3", durationSec: 2.5 } });
  });

  it("treats a damaged manifest as empty", async () => {
    mkdirSync(path.join(dir, "projects/r1/voice"), { recursive: true });
    writeFileSync(path.join(dir, "projects/r1/voice/narration.json"), "{broken");
    expect(await readManifest(new LocalFiles(dir), "r1")).toEqual({ version: 1, items: {} });
  });

  it("refuses a reel name that is not a plain slug", async () => {
    await expect(readManifest(new LocalFiles(dir), "../x")).rejects.toThrow(/reel name/i);
    await expect(writeManifest(new LocalFiles(dir), "a/b", { version: 1, items: {} })).rejects.toThrow(/reel name/i);
  });
});

import { shouldMake } from "../src/narration/lines";
import { parseJob } from "../src/jobs/logic";

describe("shouldMake", () => {
  const item = { id: "v-L1", key: "k", durationSec: 2, hash: "h1" };

  it("makes a voice that does not exist yet", async () => expect(shouldMake(undefined, "h1", true)).toBe(true));
  it("makes it again when the words or voice changed", async () => expect(shouldMake(item, "h2", true)).toBe(true));
  it("makes it again when the file has gone", async () => expect(shouldMake(item, "h1", false)).toBe(true));
  it("keeps a voice that is still right", async () => expect(shouldMake(item, "h1", true)).toBe(false));
});

describe("narrate job", () => {
  it("takes just a reel", async () => {
    expect(parseJob("narrate", { reelSlug: "r1" })).toEqual({ type: "narrate", payload: { reelSlug: "r1" } });
    expect(() => parseJob("narrate", { reelSlug: "../x" })).toThrow();
    expect(() => parseJob("narrate", {})).toThrow();
  });
});

import { isServable } from "../src/lib/security";

describe("serving narrator voices", () => {
  it("lets the page play a line's mp3, and nothing else in the voice folder", async () => {
    expect(isServable("projects/my-reel/voice/L3.mp3")).toBe(true);
    for (const k of ["projects/my-reel/voice/narration.json", "projects/my-reel/voice/L3.txt", "projects/my-reel/voice/L3.mp3.part", "projects/my-reel/voice/sub/L3.mp3", "projects/../voice/L3.mp3", "projects/My Reel/voice/L3.mp3"]) {
      expect(isServable(k), k).toBe(false);
    }
  });
});
