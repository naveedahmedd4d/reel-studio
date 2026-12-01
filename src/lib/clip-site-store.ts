import type { Files } from "../files";
import { DEFAULT_CLIP_SITE, clipSiteSchema, type ClipSite } from "./clip-site";

/** Server only: the chosen clip site is kept in the data folder. */
const KEY = "clip-site.json";

/** Read the saved site, or the defaults when nothing is saved (or the file is damaged). */
export async function loadClipSite(files: Files): Promise<ClipSite> {
  try {
    const parsed = clipSiteSchema.safeParse(JSON.parse((await files.readText(KEY)) ?? ""));
    return parsed.success ? parsed.data : DEFAULT_CLIP_SITE;
  } catch {
    return DEFAULT_CLIP_SITE;
  }
}

export async function saveClipSite(files: Files, input: unknown): Promise<ClipSite> {
  const site = clipSiteSchema.parse(input);
  await files.writeText(KEY, JSON.stringify(site, null, 2));
  return site;
}
