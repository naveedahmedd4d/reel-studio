import { LocalFiles } from "../src/files";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_CLIP_SITE, clipSiteSchema } from "../src/lib/clip-site";
import { loadClipSite, saveClipSite } from "../src/lib/clip-site-store";
import { CLIP_SITE_CATALOG } from "../src/lib/clip-sites-catalog";

const dir = () => mkdtempSync(path.join(tmpdir(), "clip-site-"));

describe("clip site settings", () => {
  it("returns the defaults when nothing is saved", async () => {
    expect(await loadClipSite(new LocalFiles(dir()))).toEqual(DEFAULT_CLIP_SITE);
  });

  it("saves and reads back a site", async () => {
    const d = dir();
    await saveClipSite(new LocalFiles(d), { ...DEFAULT_CLIP_SITE, name: "My site", url: "https://example.com/make", settings: [{ label: "Ratio", value: "9:16" }], instructions: " use image to video " });
    expect(await loadClipSite(new LocalFiles(d))).toEqual({ ...DEFAULT_CLIP_SITE, name: "My site", url: "https://example.com/make", settings: [{ label: "Ratio", value: "9:16" }], instructions: "use image to video" });
  });

  it("accepts a file saved before the limit and model notes existed", async () => {
    const d = dir();
    writeFileSync(path.join(d, "clip-site.json"), JSON.stringify({ name: "Old", url: "https://example.com", settings: [], instructions: "" }));
    expect(await loadClipSite(new LocalFiles(d))).toMatchObject({ name: "Old", dailyLimit: "", models: "", time: "" });
  });

  it("rejects addresses that are not http(s)", async () => {
    for (const url of ["javascript:alert(1)", "file:///etc/passwd", "not a url", ""]) {
      await expect(saveClipSite(new LocalFiles(dir()), { ...DEFAULT_CLIP_SITE, url })).rejects.toThrow();
    }
  });

  it("falls back to the defaults when the saved file is damaged", async () => {
    const d = dir();
    writeFileSync(path.join(d, "clip-site.json"), "{nope");
    expect(await loadClipSite(new LocalFiles(d))).toEqual(DEFAULT_CLIP_SITE);
  });
});

describe("clip site catalog", () => {
  it("lists unique ids and only web addresses the settings form would accept", async () => {
    expect(new Set(CLIP_SITE_CATALOG.map((c) => c.id)).size).toBe(CLIP_SITE_CATALOG.length);
    for (const c of CLIP_SITE_CATALOG) {
      expect(() => clipSiteSchema.parse({ ...DEFAULT_CLIP_SITE, name: c.name, url: c.url, dailyLimit: c.dailyLimit, models: c.models, time: c.time })).not.toThrow();
    }
  });

  it("covers the Veo 3, Grok and Seedance sites", async () => {
    expect(new Set(CLIP_SITE_CATALOG.map((c) => c.family))).toEqual(new Set(["veo3", "grok", "seedance"]));
    expect(CLIP_SITE_CATALOG.find((c) => c.id === "pavoai")).toMatchObject({ name: "Pavo AI", url: "https://pavoai.app/", family: "seedance" });
  });
});

import { siteSteps } from "../src/lib/clip-site";

describe("site steps", () => {
  it("names the chosen site, its model and its free limit", async () => {
    const steps = siteSteps({ ...DEFAULT_CLIP_SITE, name: "Test site", models: "Veo 3.1 Fast", dailyLimit: "10 credits a day" });
    expect(steps[0]).toContain("Test site");
    expect(steps[0]).toContain("10 credits a day");
    expect(steps[1]).toContain("Veo 3.1 Fast");
  });
  it("falls back to plain wording when nothing is known", async () => {
    const steps = siteSteps({ ...DEFAULT_CLIP_SITE, models: "", dailyLimit: "", settings: [] });
    expect(steps[1]).toBe("Choose the video model.");
    expect(steps[2]).toContain("9:16");
  });
});
