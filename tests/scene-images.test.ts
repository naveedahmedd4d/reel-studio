import { LocalFiles } from "../src/files";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { imageUploadName, isImageFile } from "../src/clips/assign";
import { isServable } from "../src/lib/security";
import { clipCards } from "../src/script/cards";
import { formatManualScript, parseManualScript } from "../src/script/manual";
import { isSceneFileName, listSceneImages, removeOtherSceneImages, sceneImageKey } from "../src/scenes/files";
import { sceneImagePrompt } from "../src/scenes/prompts";
import { scriptSchema, type Script } from "../src/schemas";
import { buildStoryScriptPrompt } from "../src/story/prompt";

describe("sceneImagePrompt", () => {
  const line = { character: "gendu", motion: "leans toward the camera with a grin" };

  it("uses the writer's picture prompt and adds the shape and 'no text' once", async () => {
    const p = sceneImagePrompt({ imagePrompt: "A boy stares at a leather satchel on a lamp-lit road at night." }, line);
    expect(p).toContain("A boy stares at a leather satchel on a lamp-lit road at night.");
    expect(p.match(/Vertical 9:16/g)).toHaveLength(1);
    expect(p.match(/No text/g)).toHaveLength(1);
  });

  it("asks for a horizontal picture for a wide reel, and rewrites a 'vertical 9:16' the writer used", async () => {
    const p = sceneImagePrompt({ imagePrompt: "A village by the sea, vertical 9:16." }, line, "16:9");
    expect(p).toMatch(/horizontal 16:9/i);
    expect(p).not.toMatch(/9:16/);
  });

  it("builds a prompt from the scene's motion and character when the writer gave none", async () => {
    const p = sceneImagePrompt({}, line);
    expect(p).toContain("gendu");
    expect(p).toContain("leans toward the camera with a grin");
    expect(p).toMatch(/3D Pixar-style/);
  });

  it("does not put the narrator in the picture", async () => {
    const p = sceneImagePrompt({}, { character: "narrator", motion: "A quiet village at dawn" });
    expect(p).toContain("A quiet village at dawn");
    expect(p).not.toMatch(/narrator/i);
  });

  it("stays tidy when there is no motion", async () => {
    const p = sceneImagePrompt({}, { character: "gendu", motion: "" });
    expect(p).not.toMatch(/\s{2}/);
    expect(p.length).toBeGreaterThan(20);
  });
});

describe("scene picture file names", () => {
  it("accepts only G<number> with a picture extension, in lower case", async () => {
    for (const n of ["G1.jpg", "G12.png", "G3.webp", "G4.jpeg"]) expect(isSceneFileName(n), n).toBe(true);
    for (const n of ["g1.jpg", "G1.mp4", "G1.gif", "../G1.jpg", "G1.jpg.part", "G.jpg", "scene1.jpg", "G1/x.jpg", "G1.PNG"]) expect(isSceneFileName(n), n).toBe(false);
  });

  it("names an upload after its scene and keeps a picture extension", async () => {
    expect(imageUploadName("G3", "Random Name.PNG")).toBe("G3.png");
    expect(imageUploadName("G2", "x.jpeg")).toBe("G2.jpeg");
    expect(imageUploadName("G2", "x.heic")).toBe("G2.jpg");
    expect(imageUploadName("G2", "noext")).toBe("G2.jpg");
  });

  it("knows which files are pictures it can use", async () => {
    for (const n of ["a.png", "a.JPG", "a.jpeg", "a.webp"]) expect(isImageFile(n), n).toBe(true);
    for (const n of ["a.gif", "a.heic", "a.mp4", "a"]) expect(isImageFile(n), n).toBe(false);
  });

  it("keeps a scene picture inside the reel's scenes folder", async () => {
    expect(sceneImageKey("my-reel", "G1.png")).toBe("projects/my-reel/scenes/G1.png");
    expect(() => sceneImageKey("../x", "G1.png")).toThrow(/reel name/i);
    expect(() => sceneImageKey("my-reel", "../G1.png")).toThrow(/scene picture/i);
  });

  it("can be played from the page, and nothing else in that folder", async () => {
    expect(isServable("projects/my-reel/scenes/G1.png")).toBe(true);
    for (const k of ["projects/my-reel/scenes/G1.mp4", "projects/my-reel/scenes/G1.png.part", "projects/my-reel/scenes/sub/G1.png", "projects/my-reel/scenes/notes.txt", "projects/My Reel/scenes/G1.png"]) expect(isServable(k), k).toBe(false);
  });
});

describe("listSceneImages / removeOtherSceneImages", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), "rs-scenes-")); mkdirSync(path.join(dir, "projects/r1/scenes"), { recursive: true }); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const put = (n: string) => writeFileSync(path.join(dir, "projects/r1/scenes", n), "x");

  it("lists each scene's picture by slot, ignoring other files", async () => {
    for (const n of ["G1.png", "G2.jpg", "G10.webp", "notes.txt", "G3.mp4", "G4.jpg.part", "g5.jpg"]) put(n);
    expect(await listSceneImages(new LocalFiles(dir), "r1")).toEqual({ G1: "projects/r1/scenes/G1.png", G2: "projects/r1/scenes/G2.jpg", G10: "projects/r1/scenes/G10.webp" });
  });

  it("is empty when there is no folder or no pictures", async () => {
    expect(await listSceneImages(new LocalFiles(dir), "none")).toEqual({});
    expect(await listSceneImages(new LocalFiles(dir), "r1")).toEqual({});
  });

  it("refuses a reel name that is not a plain slug", async () => await expect(listSceneImages(new LocalFiles(dir), "../x")).rejects.toThrow(/reel name/i));

  it("removes the older picture of a scene when a new one with another extension is saved", async () => {
    for (const n of ["G1.png", "G1.jpg", "G1.webp", "G2.jpg"]) put(n);
    await removeOtherSceneImages(new LocalFiles(dir), "r1", "G1", "G1.png");
    expect(existsSync(path.join(dir, "projects/r1/scenes/G1.png"))).toBe(true);
    expect(existsSync(path.join(dir, "projects/r1/scenes/G1.jpg"))).toBe(false);
    expect(existsSync(path.join(dir, "projects/r1/scenes/G1.webp"))).toBe(false);
    expect(existsSync(path.join(dir, "projects/r1/scenes/G2.jpg"))).toBe(true);
  });
});

describe("clip cards with scene pictures", () => {
  const script: Script = {
    schema: 1, title: "T", language: "en", characters: ["gendu", "narrator"],
    lines: [{ id: "L1", character: "gendu", language: "en", text: { en: "Hi" }, motion: "waves" }, { id: "L2", character: "narrator", language: "en", text: { en: "A village." }, motion: "A quiet village" }],
    clips: [{ slot: "G1", lineIds: ["L1"], references: [] }, { slot: "G2", lineIds: ["L2"], references: [] }],
  };
  const opts = { characterImages: { gendu: "Characters/gendu.jpg" }, status: {} };

  it("puts the scene picture first and the character photos after it", async () => {
    const cards = clipCards(script, { ...opts, sceneImages: { G1: "projects/r/scenes/G1.png" } });
    expect(cards[0]?.references.map((r) => [r.label, r.character, r.fileName])).toEqual([["@image1", "scene", "G1.png"], ["@image2", "gendu", "gendu.jpg"]]);
    expect(cards[0]?.prompt).toMatch(/Start from @image1/);
    expect(cards[0]?.prompt).toMatch(/@image2/);
  });

  it("keeps a narrated scene to its picture and says no one speaks", async () => {
    const cards = clipCards(script, { ...opts, sceneImages: { G2: "projects/r/scenes/G2.jpg" } });
    expect(cards[1]?.references.map((r) => r.label)).toEqual(["@image1"]);
    expect(cards[1]?.prompt).toMatch(/Start from @image1/);
    expect(cards[1]?.prompt).toMatch(/no one speaks/i);
  });

  it("leaves a scene without a picture as it was", async () => {
    const cards = clipCards(script, { ...opts, sceneImages: { G2: "projects/r/scenes/G2.jpg" } });
    expect(cards[0]?.references.map((r) => r.label)).toEqual(["@image1"]);
    expect(cards[0]?.prompt).not.toMatch(/Start from/);
    expect(cards[0]?.prompt).toMatch(/Use @image1 as the character/);
  });

  it("works with no scene pictures at all", async () => {
    expect(clipCards(script, opts)[0]?.references).toHaveLength(1);
  });
});

describe("image: in scripts", () => {
  const ctx = { characters: { gendu: {} }, title: "T" };

  it("is kept as the scene's picture prompt", async () => {
    const s = parseManualScript("[gendu]\nen: Hi\nimage: A lamp-lit road at night, the boy holds a satchel", ctx);
    expect(s.clips[0]?.imagePrompt).toBe("A lamp-lit road at night, the boy holds a satchel");
  });

  it("is optional, and written back out and read again", async () => {
    const s = parseManualScript("[gendu]\nen: Hi\nimage: A road\n\n[gendu]\nen: Bye", ctx);
    expect(s.clips[1]?.imagePrompt).toBeUndefined();
    expect(parseManualScript(formatManualScript(s), ctx).clips.map((c) => c.imagePrompt)).toEqual(["A road", undefined]);
  });

  it("is limited in length by the schema", async () => {
    const base = { schema: 1, title: "T", language: "en", characters: ["a"], lines: [{ id: "L1", character: "a", language: "en", text: { en: "x" }, motion: "" }] };
    expect(scriptSchema.safeParse({ ...base, clips: [{ slot: "G1", lineIds: ["L1"], references: [], imagePrompt: "x".repeat(800) }] }).success).toBe(true);
    expect(scriptSchema.safeParse({ ...base, clips: [{ slot: "G1", lineIds: ["L1"], references: [], imagePrompt: "x".repeat(801) }] }).success).toBe(false);
  });

  it("is asked for by the story writer", async () => {
    const outline = { title: "T", premise: "P", roles: [], beats: [{ id: "s1", summary: "A thing happens." }] };
    const p = buildStoryScriptPrompt({ outline, characters: ["gendu"], language: "en", changeLevel: "medium", lineCount: 6 });
    expect(p).toMatch(/imagePrompt/);
    expect(p).toMatch(/still picture/i);
  });
});

import { sniffImage } from "../src/scenes/files";
import { sceneCards } from "../src/scenes/cards";

describe("sniffImage", () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
  const webp = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);

  it("recognises a PNG, a JPEG and a WebP by their first bytes", async () => {
    expect(sniffImage(png)).toBe("png");
    expect(sniffImage(jpg)).toBe("jpg");
    expect(sniffImage(webp)).toBe("webp");
  });

  it("refuses anything else, even with a picture file name", async () => {
    expect(sniffImage(Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0]))).toBeNull(); // GIF
    expect(sniffImage(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(sniffImage(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45]))).toBeNull(); // WAV
    expect(sniffImage(new Uint8Array(0))).toBeNull();
  });
});

describe("sceneCards", () => {
  const script: Script = {
    schema: 1, title: "T", language: "en", format: "16:9", characters: ["gendu", "narrator"],
    lines: [{ id: "L1", character: "gendu", language: "en", text: { en: "Hi" }, motion: "waves" }, { id: "L2", character: "narrator", language: "en", text: { en: "A village." }, motion: "A quiet village" }],
    clips: [{ slot: "G1", lineIds: ["L1"], imagePrompt: "Gendu on a rooftop at dusk.", references: [] }, { slot: "G2", lineIds: ["L2"], references: [] }],
  };

  it("gives each scene its picture prompt, the character photo to attach, and its picture if there is one", async () => {
    const cards = sceneCards(script, { characterImages: { gendu: "Characters/gendu.jpg" }, sceneImages: { G2: "projects/r/scenes/G2.png" } });
    expect(cards[0]).toMatchObject({ slot: "G1", character: "gendu", image: null });
    expect(cards[0]?.prompt).toMatch(/Gendu on a rooftop at dusk\..*Horizontal 16:9/);
    expect(cards[0]?.photos).toEqual([{ character: "gendu", key: "Characters/gendu.jpg", fileName: "gendu.jpg" }]);
    expect(cards[1]).toMatchObject({ slot: "G2", character: "narrator", image: "projects/r/scenes/G2.png", photos: [] });
  });

  it("is empty when the script has no clips", async () => {
    expect(sceneCards({ ...script, clips: [] }, { characterImages: {}, sceneImages: {} })).toEqual([]);
  });
});
