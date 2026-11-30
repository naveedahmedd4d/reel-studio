import { describe, expect, it } from "vitest";
import { autoAssign, reassign, strictSlot, uploadName, uploadPlan, type PickedFile } from "../src/clips/assign";

const f = (name: string, lastModified = 0): PickedFile => ({ name, lastModified });
const slots = ["G1", "G2", "G3", "G4"];

describe("strictSlot", () => {
  it.each([
    ["G1.mp4", "G1"], ["g3.mov", "G3"], ["scene03.mp4", "G3"], ["Scene 7 final.mp4", "G7"], ["clip_2.mp4", "G2"], ["shot-10.mp4", "G10"], ["04.mp4", "G4"], ["12.webm", "G12"],
  ])("maps %s to %s", (name, slot) => expect(strictSlot(name)).toBe(slot));

  it.each([
    "2f1c9a7e-41b0.mp4", "7d3e_video.mp4", "9ab.mp4", "1080p-final.mp4", "video (3).mp4", "IMG_0042.mov", "intro.mp4", "G.mp4", "G0.mp4", ".DS_Store", "notes.txt", "20260930_120000.mp4",
  ])("does not guess a slot for %s", (name) => expect(strictSlot(name)).toBeNull());
});

describe("uploadName", () => {
  it("names the upload after the slot and keeps a video extension in lower case", () => {
    expect(uploadName("G3", "Random Name.MP4")).toBe("G3.mp4");
    expect(uploadName("G1", "x.mov")).toBe("G1.mov");
    expect(uploadName("G2", "x.webm")).toBe("G2.webm");
  });

  it("falls back to mp4 when the extension is missing or not a video type", () => {
    expect(uploadName("G1", "noext")).toBe("G1.mp4");
    expect(uploadName("G1", "x.exe")).toBe("G1.mp4");
  });
});

describe("autoAssign", () => {
  it("uses file names that already say which scene they are", () => {
    const r = autoAssign([f("G2.mp4"), f("G1.mp4"), f("scene04.mp4")], slots, []);
    expect(r.map((a) => [a.file.name, a.slot, a.why])).toEqual([["G2.mp4", "G2", "name"], ["G1.mp4", "G1", "name"], ["scene04.mp4", "G4", "name"]]);
  });

  it("puts files with random names into the free scenes in the order they were made", () => {
    const r = autoAssign([f("b.mp4", 300), f("a.mp4", 100), f("c.mp4", 200)], slots, []);
    const bySlot = Object.fromEntries(r.map((a) => [a.slot, a.file.name]));
    expect(bySlot).toEqual({ G1: "a.mp4", G2: "c.mp4", G3: "b.mp4" });
    expect(r.every((a) => a.why === "order")).toBe(true);
  });

  it("returns the assignments in the order the files were given", () => {
    const r = autoAssign([f("zz.mp4", 5), f("aa.mp4", 1)], slots, []);
    expect(r.map((a) => a.file.name)).toEqual(["zz.mp4", "aa.mp4"]);
  });

  it("breaks ties in time by file name", () => {
    const r = autoAssign([f("b.mp4", 1), f("a.mp4", 1)], slots, []);
    expect(r.find((a) => a.file.name === "a.mp4")?.slot).toBe("G1");
  });

  it("fills only the scenes named by files first, then the gaps", () => {
    const r = autoAssign([f("G2.mp4"), f("random.mp4", 1)], slots, []);
    expect(r.find((a) => a.file.name === "random.mp4")?.slot).toBe("G1");
  });

  it("never overwrites a clip that is already ready unless a file is named for it", () => {
    const r = autoAssign([f("a.mp4", 1), f("b.mp4", 2)], slots, ["G1", "G2"]);
    expect(r.map((a) => a.slot)).toEqual(["G3", "G4"]);
    const named = autoAssign([f("G1.mp4")], slots, ["G1"]);
    expect(named[0]?.slot).toBe("G1");
  });

  it("leaves extra files without a scene", () => {
    const r = autoAssign([f("a.mp4", 1), f("b.mp4", 2), f("c.mp4", 3)], ["G1", "G2"], []);
    expect(r.map((a) => a.slot)).toEqual(["G1", "G2", null]);
    expect(r[2]?.why).toBe("none");
  });

  it("ignores a file named for a scene the script does not have, and treats it like any other file", () => {
    const r = autoAssign([f("G9.mp4", 1)], slots, []);
    expect(r[0]).toMatchObject({ slot: "G1", why: "order" });
  });

  it("keeps the newest of two files named for the same scene, and finds the other one a free scene", () => {
    const r = autoAssign([f("G1.mp4", 1), f("scene01.mp4", 2)], slots, []);
    expect(r.find((a) => a.file.name === "scene01.mp4")?.slot).toBe("G1");
    expect(r.find((a) => a.file.name === "G1.mp4")).toMatchObject({ slot: "G2", why: "order" });
  });

  it("orders scenes as numbers, so G10 comes after G2", () => {
    const ten = Array.from({ length: 11 }, (_, i) => `G${i + 1}`);
    const r = autoAssign(Array.from({ length: 11 }, (_, i) => f(`f${i}.mp4`, i)), ten, []);
    expect(r.map((a) => a.slot)).toEqual(ten);
  });

  it("copes with no files and no scenes", () => {
    expect(autoAssign([], slots, [])).toEqual([]);
    expect(autoAssign([f("a.mp4")], [], [])[0]?.slot).toBeNull();
  });

  it("never gives one scene to two files", () => {
    const r = autoAssign([f("G1.mp4"), f("x.mp4", 1), f("y.mp4", 2), f("z.mp4", 3)], slots, []);
    const used = r.map((a) => a.slot).filter(Boolean);
    expect(new Set(used).size).toBe(used.length);
  });
});

describe("reassign", () => {
  const base = () => autoAssign([f("a.mp4", 1), f("b.mp4", 2)], slots, []);

  it("moves a file to another scene by hand", () => {
    const r = reassign(base(), 0, "G4");
    expect(r[0]).toMatchObject({ slot: "G4", why: "manual" });
  });

  it("takes the scene from the file that had it, which then has none", () => {
    const r = reassign(base(), 0, "G2"); // b.mp4 had G2
    expect(r[0]?.slot).toBe("G2");
    expect(r[1]).toMatchObject({ slot: null, why: "none" });
  });

  it("can clear a file's scene to skip it", () => {
    expect(reassign(base(), 1, null)[1]).toMatchObject({ slot: null, why: "none" });
  });

  it("does not change the list it was given", () => {
    const before = base();
    const copy = JSON.stringify(before);
    reassign(before, 0, "G3");
    expect(JSON.stringify(before)).toBe(copy);
  });

  it("ignores a position that does not exist", () => {
    expect(reassign(base(), 9, "G1")).toEqual(base());
  });
});

describe("uploadPlan", () => {
  it("lists only the assigned files, each renamed for its scene", () => {
    const a = reassign(autoAssign([f("x.mp4", 1), f("y.MOV", 2)], slots, []), 0, null);
    expect(uploadPlan(a)).toEqual([{ file: f("y.MOV", 2), name: "G2.mov" }]);
  });
});
