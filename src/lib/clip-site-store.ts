import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DEFAULT_CLIP_SITE, clipSiteSchema, type ClipSite } from "./clip-site";

/** Server only: the chosen clip site is kept in the data folder. */
const FILE = "clip-site.json";

/** Read the saved site, or the defaults when nothing is saved (or the file is damaged). */
export function loadClipSite(dataDir: string): ClipSite {
  try {
    const parsed = clipSiteSchema.safeParse(JSON.parse(readFileSync(path.join(dataDir, FILE), "utf8")));
    return parsed.success ? parsed.data : DEFAULT_CLIP_SITE;
  } catch {
    return DEFAULT_CLIP_SITE;
  }
}

export function saveClipSite(dataDir: string, input: unknown): ClipSite {
  const site = clipSiteSchema.parse(input);
  mkdirSync(dataDir, { recursive: true });
  const dest = path.join(dataDir, FILE);
  const tmp = `${dest}.part`;
  writeFileSync(tmp, JSON.stringify(site, null, 2));
  renameSync(tmp, dest);
  return site;
}

