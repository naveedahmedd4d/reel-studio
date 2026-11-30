import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scriptForCast } from "../src/script/cast";
import { scriptSchema } from "../src/schemas";
import { readOutline, saveOutline } from "../src/story/store";
import type { Outline } from "../src/story/outline";

const outline: Outline = { title: "T", premise: "P", roles: [], beats: [{ id: "s1", summary: "Something happens." }] };

describe("saveOutline / readOutline", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), "rs-story-")); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("saves under the reel and reads it back", () => {
    saveOutline(dir, "my-reel", outline);
    expect(readOutline(dir, "my-reel")).toEqual(outline);
  });

  it("returns null when there is no outline or the file is damaged", () => {
    expect(readOutline(dir, "my-reel")).toBeNull();
    mkdirSync(path.join(dir, "projects/my-reel/story"), { recursive: true });
    writeFileSync(path.join(dir, "projects/my-reel/story/outline.json"), "{broken");
    expect(readOutline(dir, "my-reel")).toBeNull();
    writeFileSync(path.join(dir, "projects/my-reel/story/outline.json"), JSON.stringify({ title: "only a title" }));
    expect(readOutline(dir, "my-reel")).toBeNull();
  });

  it("refuses a reel name that is not a plain slug", () => {
    expect(() => saveOutline(dir, "../x", outline)).toThrow(/reel name/i);
    expect(() => readOutline(dir, "a/b")).toThrow(/reel name/i);
  });
});

describe("scriptForCast", () => {
  const script = {
    schema: 1, title: "T", language: "en", characters: ["gendu", "zed"],
    lines: [{ id: "L1", character: "gendu", language: "en", text: { en: "Hi" }, motion: "" }, { id: "L2", character: "zed", language: "en", text: { en: "Yo" }, motion: "" }],
    clips: [],
  };

  it("passes a script that uses only the chosen characters", () => {
    const ok = { ...script, characters: ["gendu"], lines: [script.lines[0]] };
    expect(scriptForCast(["gendu", "junaid"]).safeParse(ok).success).toBe(true);
  });

  it("rejects a script that invents a character, naming the allowed ones so the writer can fix it", () => {
    const r = scriptForCast(["gendu", "junaid"]).safeParse(script);
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toMatch(/zed/);
    expect(JSON.stringify(r.error?.issues)).toMatch(/gendu, junaid/);
  });

  it("still applies every rule of the normal script schema", () => {
    expect(scriptSchema.safeParse({ ...script, lines: [] }).success).toBe(false);
    expect(scriptForCast(["gendu", "zed"]).safeParse({ ...script, lines: [] }).success).toBe(false);
  });
});
