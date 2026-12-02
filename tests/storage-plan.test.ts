import { describe, expect, it } from "vitest";
import { storeFromEnv } from "../src/storage";
import { syncPlan } from "../src/storage/plan";
import { CLOUD_SAFE_JOB_TYPES } from "../src/worker/drain-logic";

describe("syncPlan", () => {
  it("pulls and pushes the reel folder for reel jobs", () => {
    for (const type of ["analyze", "ingest_clips", "align"] as const) {
      expect(syncPlan(type, { reelSlug: "office-skit" })).toEqual({ pull: ["projects/office-skit/"], push: ["projects/office-skit/"] });
    }
  });

  it("also pulls characters.json for write_script", () => {
    expect(syncPlan("write_script", { reelSlug: "r1" })?.pull).toEqual(["projects/r1/", "characters.json"]);
  });

  it("also pulls the chosen music file for build and preview", () => {
    expect(syncPlan("build", { reelSlug: "r1", music: "music/calm.mp3" })?.pull).toEqual(["projects/r1/", "music/calm.mp3"]);
    expect(syncPlan("preview", { reelSlug: "r1" })?.pull).toEqual(["projects/r1/"]);
  });

  it("returns null for jobs that touch no reel folder", () => {
    expect(syncPlan("noop", {})).toBeNull();
    expect(syncPlan("sync_source", { sourceId: 1 })).toBeNull();
  });

  it("refuses a slug that is not a plain slug, so a payload can never reach other folders", () => {
    expect(() => syncPlan("align", { reelSlug: "../other" })).toThrow(/slug/i);
    expect(() => syncPlan("align", { reelSlug: "a/b" })).toThrow(/slug/i);
    expect(() => syncPlan("align", {})).toThrow(/slug/i);
  });

  it("refuses a music key outside the music folders", () => {
    expect(() => syncPlan("build", { reelSlug: "r1", music: "../../etc/passwd" })).toThrow(/music/i);
  });

  it("has a plan for every job type a cloud worker may claim that touches files", () => {
    for (const type of CLOUD_SAFE_JOB_TYPES) {
      if (type === "noop" || type === "viral_run") { expect(syncPlan(type, {}), `${type} touches no files`).toBeNull(); continue; }
      expect(() => syncPlan(type, { reelSlug: "r1" }), `no sync plan for cloud job '${type}'`).not.toThrow();
      expect(syncPlan(type, { reelSlug: "r1" }), `no sync plan for cloud job '${type}'`).not.toBeNull();
    }
  });
});

describe("syncPlan for the story and narrator jobs", () => {
  it("covers every reel job that touches the reel folder", () => {
    for (const type of ["fetch_transcript", "extract_story", "write_story", "narrate"] as const) {
      expect(syncPlan(type, { reelSlug: "r1" })!.push).toEqual(["projects/r1/"]);
    }
  });
  it("pulls characters.json for the jobs that read it, and the clip site for write_story", () => {
    expect(syncPlan("narrate", { reelSlug: "r1" })!.pull).toEqual(["projects/r1/", "characters.json"]);
    expect(syncPlan("write_story", { reelSlug: "r1" })!.pull).toEqual(["projects/r1/", "characters.json", "clip-site.json"]);
    expect(syncPlan("extract_story", { reelSlug: "r1" })!.pull).toEqual(["projects/r1/"]);
  });
});

describe("storeFromEnv", () => {
  it("is off (null) when no driver is set, so the Mac keeps using its own folder", () => {
    expect(storeFromEnv({})).toBeNull();
    expect(storeFromEnv({ STORAGE_DRIVER: "" })).toBeNull();
    expect(storeFromEnv({ STORAGE_DRIVER: "local" })).toBeNull();
  });

  it("builds a folder-backed store for the 'dir' driver", () => {
    expect(storeFromEnv({ STORAGE_DRIVER: "dir", STORAGE_DIR: "/tmp/x" })).not.toBeNull();
  });

  it("needs STORAGE_DIR for the 'dir' driver", () => {
    expect(() => storeFromEnv({ STORAGE_DRIVER: "dir" })).toThrow(/STORAGE_DIR/);
  });

  it("fails loudly on a driver that is not built yet instead of silently using local disk", () => {
    expect(() => storeFromEnv({ STORAGE_DRIVER: "r2" })).toThrow(/not available yet|unsupported/i);
  });
});
