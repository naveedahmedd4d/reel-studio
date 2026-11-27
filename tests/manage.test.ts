import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HttpError } from "../src/lib/security";
import { BUSY_JOB_STATUSES, TRASH_DIR, moveToTrash, titleSchema, trashTarget, undoTrash } from "../src/reels/manage";

let dir: string;
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), "reels-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const project = (slug: string, files: Record<string, string> = { "clips/G1.mp4": "video", "notes.txt": "keep me" }) => {
  for (const [name, text] of Object.entries(files)) {
    const p = path.join(dir, "projects", slug, name);
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
};

describe("titleSchema", () => {
  it("trims the title", () => expect(titleSchema.parse({ title: "  Ammi ke kangan  " }).title).toBe("Ammi ke kangan"));
  it.each([["", /empty/], ["   ", /empty/], ["x".repeat(121), /too long/]])("rejects %j", (title, msg) =>
    expect(() => titleSchema.parse({ title })).toThrow(msg));
  it("rejects a missing or non-string title", () => {
    expect(() => titleSchema.parse({})).toThrow();
    expect(() => titleSchema.parse({ title: 42 })).toThrow();
  });
  it("accepts Urdu text", () => expect(titleSchema.parse({ title: "امی کے کنگن" }).title).toBe("امی کے کنگن"));
});

describe("trashTarget", () => {
  const now = new Date("2026-11-28T12:30:45.123Z");
  it("lives inside the trash folder and carries a timestamp", () => {
    expect(trashTarget("/data", "office-skit", now)).toBe(path.join("/data", TRASH_DIR, "office-skit-2026-11-28T12-30-45-123Z"));
  });
  it.each(["../etc", "a/b", "", "UPPER", "-lead"])("refuses the unsafe name %j", (slug) =>
    expect(() => trashTarget("/data", slug, now)).toThrow(HttpError));
});

describe("moveToTrash", () => {
  const now = new Date("2026-11-28T12:30:45.123Z");

  it("moves the whole folder, keeping every file, and leaves other reels alone", () => {
    project("drama");
    project("other");
    const to = moveToTrash(dir, "drama", now)!;
    expect(existsSync(path.join(dir, "projects", "drama"))).toBe(false);
    expect(readFileSync(path.join(to, "clips/G1.mp4"), "utf8")).toBe("video");
    expect(readFileSync(path.join(to, "notes.txt"), "utf8")).toBe("keep me");
    expect(existsSync(path.join(dir, "projects", "other", "notes.txt"))).toBe(true);
  });

  it("returns null when the reel has no folder", () => expect(moveToTrash(dir, "ghost", now)).toBeNull());

  it("does not touch a project's JSON file or the out folder", () => {
    project("drama");
    writeFileSync(path.join(dir, "projects", "drama.json"), "{}");
    mkdirSync(path.join(dir, "out"));
    writeFileSync(path.join(dir, "out", "drama-ur.mp4"), "final");
    moveToTrash(dir, "drama", now);
    expect(existsSync(path.join(dir, "projects", "drama.json"))).toBe(true);
    expect(existsSync(path.join(dir, "out", "drama-ur.mp4"))).toBe(true);
  });

  it("keeps two deletes of the same name apart", () => {
    project("drama");
    const first = moveToTrash(dir, "drama", now)!;
    project("drama", { "second.txt": "2" });
    const second = moveToTrash(dir, "drama", new Date(now.getTime() + 1000))!;
    expect(first).not.toBe(second);
    expect(existsSync(path.join(first, "notes.txt"))).toBe(true);
    expect(existsSync(path.join(second, "second.txt"))).toBe(true);
  });

  it("can be undone, putting the folder back", () => {
    project("drama");
    const to = moveToTrash(dir, "drama", now)!;
    undoTrash(to, dir, "drama");
    expect(readFileSync(path.join(dir, "projects", "drama", "notes.txt"), "utf8")).toBe("keep me");
    expect(existsSync(to)).toBe(false);
  });

  it("refuses names that could escape the data folder", () => {
    expect(() => moveToTrash(dir, "../outside", now)).toThrow(HttpError);
    expect(() => moveToTrash(dir, "a/../../b", now)).toThrow(HttpError);
  });
});

describe("busy jobs", () => {
  it("blocks deletion while work is waiting or running, but not once finished", () => {
    expect([...BUSY_JOB_STATUSES].sort()).toEqual(["queued", "running", "waiting_for_quota"]);
    for (const done of ["done", "failed", "cancelled"]) expect(BUSY_JOB_STATUSES as readonly string[]).not.toContain(done);
  });
});
