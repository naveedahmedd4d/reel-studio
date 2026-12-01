import { z } from "zod";
import { CLIP_SETTINGS } from "../script/cards";

const httpUrl = z.string().trim().max(500).refine((u) => {
  try { return ["http:", "https:"].includes(new URL(u).protocol); } catch { return false; }
}, "must be a web address starting with http:// or https://");

export const clipSiteSchema = z.object({
  name: z.string().trim().min(1).max(60),
  url: httpUrl,
  /** What to set on the site before pressing Generate: label + value pairs. */
  settings: z.array(z.object({ label: z.string().trim().min(1).max(40), value: z.string().trim().max(80) })).max(12),
  /** Free-text steps shown on every clip card (for example "pick Image to Video, upload @image1 first"). */
  instructions: z.string().trim().max(1000),
  /** Optional notes about the chosen site, shown beside the Open button. */
  dailyLimit: z.string().trim().max(200).default(""),
  models: z.string().trim().max(200).default(""),
  time: z.string().trim().max(200).default(""),
});
export type ClipSite = z.infer<typeof clipSiteSchema>;

export const DEFAULT_CLIP_SITE: ClipSite = {
  name: "Video site",
  url: "https://grok.com/imagine",
  settings: CLIP_SETTINGS.map((s) => ({ ...s })),
  instructions: "",
  dailyLimit: "About 5 videos a day on a standard X account (unconfirmed)",
  models: "Grok Imagine Video 1.5",
  time: "6 s clips",
};

/** How long a clip is on your video site, from its Length or Duration setting (6 seconds when that is not a plain number). */
export function clipSecondsFromSite(site: Pick<ClipSite, "settings">): number {
  const s = site.settings.find((x) => /length|duration/i.test(x.label));
  const n = Number(/(\d+(?:\.\d+)?)/.exec(s?.value ?? "")?.[1]);
  return Number.isFinite(n) && n > 0 ? n : 6;
}

/** The steps for using a chosen site with Reel Studio, in plain words. */
export function siteSteps(site: ClipSite): string[] {
  const set = site.settings.filter((x) => x.value).map((x) => `${x.label} ${x.value}`).join(", ");
  return [
    `Open ${site.name} and sign in or sign up.${site.dailyLimit ? ` Free use: ${site.dailyLimit}.` : ""}`,
    site.models ? `Choose the model: ${site.models}.` : "Choose the video model.",
    set ? `Set: ${set}.` : "Set the video to vertical 9:16.",
    "In Reel Studio, open your reel and go to the Clips step. Upload the pictures shown there (@image1 first), then press Copy prompt and paste it into the site.",
    "Press Generate. When the clip is ready, save it with the file name shown on its card (for example clip-1.mp4) before you leave the site.",
    "Check that the saved clip has no watermark. Free plans often add one.",
    "Back in Reel Studio, upload all the clips together. The app lines them up and builds the reel.",
  ];
}
