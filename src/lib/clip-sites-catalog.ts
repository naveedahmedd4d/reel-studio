/**
 * Websites where clips can be made by hand. The numbers come from each site's own marketing page (checked 2026-11-30),
 * not from testing, so they can be out of date. "Not stated" means the page gave no figure.
 */
export interface CatalogSite {
  id: string;
  name: string;
  url: string;
  family: "veo3" | "grok" | "seedance";
  dailyLimit: string;
  models: string;
  /** Length of one clip and when the allowance refills. */
  time: string;
  note?: string;
  /** Checked by the owner of this app, not just read from a marketing page. */
  verified?: boolean;
}

/** Shown on each row and on the filter buttons. */
export const FAMILY_LABEL: Record<CatalogSite["family"], string> = { veo3: "Veo 3", grok: "Grok", seedance: "Seedance" };

const NS = "Not stated";

export const CLIP_SITE_CATALOG: readonly CatalogSite[] = [
  { id: "vidogrid", name: "VidoGrid", verified: true, url: "https://vidogrid.ai", family: "veo3", dailyLimit: `${NS} (a directory listing mentions up to 6000 generations a month, probably a paid plan)`, models: "Veo 3.1 Fast, Veo 3.1 Lite (from a directory listing)", time: NS, note: "Check its own pricing page for free credits and whether it has Grok." },
  { id: "grok-official", name: "Grok Imagine (grok.com)", url: "https://grok.com/imagine", family: "grok", dailyLimit: "About 5 videos a day on a standard X account (one source says it now needs SuperGrok)", models: "Grok Imagine Video 1.5", time: "6 s clips; refill time not stated", note: "Official site. Unconfirmed which plan is needed." },
  { id: "vo3ai", name: "vo3ai.com", url: "https://www.vo3ai.com/free-text-to-video-generator", family: "veo3", dailyLimit: "3 free credits, then +10 credits a day for daily check-ins", models: "Veo 3", time: `${NS}; daily check-in`, note: "No watermark claimed." },
  { id: "myedit", name: "MyEdit Veo 3", url: "https://myedit.online/en/video-editor/veo-3", family: "veo3", dailyLimit: "Daily bonus credits, then from 2 credits per second of video", models: "Veo 3", time: `${NS}; daily bonus` },
  { id: "easemate-veo", name: "EaseMate AI (Veo 3)", url: "https://www.easemate.ai/veo-3-video-generator", family: "veo3", dailyLimit: "30 free credits after login", models: "Veo 3", time: `${NS}; one-time credits` },
  { id: "veoaifree-app", name: "VeoAIFree (.app)", url: "https://veoaifree.app/", family: "veo3", dailyLimit: "Claims unlimited, no sign-up (unverified)", models: "Veo 3", time: NS, note: "Treat the unlimited claim with caution." },
  { id: "veoaifree-com", name: "VeoAIFree (.com)", url: "https://veoaifree.com/", family: "veo3", dailyLimit: "Claims unlimited (unverified)", models: "Veo 3.1", time: NS, note: "Treat the unlimited claim with caution." },
  { id: "digen", name: "Digen Veo", url: "https://digen.ai/veo", family: "veo3", dailyLimit: "Claims no limits (unverified)", models: "Veo", time: NS },
  { id: "useveo3ai", name: "useveo3ai.com", url: "https://useveo3ai.com/", family: "veo3", dailyLimit: NS, models: "Veo 3", time: NS },
  { id: "freevideogenerator", name: "freevideogenerator.io", url: "https://freevideogenerator.io/tools/veo3-video-generator", family: "veo3", dailyLimit: NS, models: "Veo 3", time: NS },
  { id: "fal-grok", name: "fal.ai Grok Imagine", url: "https://fal.ai/grok-imagine-free", family: "grok", dailyLimit: "No fixed daily limit; free runs depend on an active offer and your eligibility", models: "Grok Imagine", time: "Shows remaining runs and refill time on the page" },
  { id: "sunra", name: "Sunra", url: "https://sunra.ai/grok-imagine", family: "grok", dailyLimit: "Free daily credits (amount not stated), no X account needed", models: "Grok Imagine", time: "Daily credits" },
  { id: "familypro", name: "FamilyPro", url: "https://familypro.io/en/grok-imagine", family: "grok", dailyLimit: "Free daily credits (amount not stated)", models: "Grok Imagine", time: "Resets at a fixed time each day" },
  { id: "easemate-grok", name: "EaseMate AI (Grok Imagine)", url: "https://www.easemate.ai/grok-imagine-ai-video-generator", family: "grok", dailyLimit: "Free credits for sign-up and daily check-in", models: "Grok Imagine", time: "Daily check-in" },
  { id: "adskull", name: "adskull.io", url: "https://adskull.io/en/free/grok-imagine", family: "grok", dailyLimit: NS, models: "Grok Imagine", time: NS },
  { id: "imagine-grok-com", name: "imagine-grok.com", url: "https://imagine-grok.com/grok-video", family: "grok", dailyLimit: NS, models: "Grok Imagine (with audio)", time: NS },
  { id: "imaginegrokai", name: "imaginegrokai.com", url: "https://imaginegrokai.com/grok-video", family: "grok", dailyLimit: NS, models: "Grok video, Seedance 2.0", time: NS },
  { id: "grokimagineai", name: "grokimagineai.io", url: "https://grokimagineai.io/image-to-video", family: "grok", dailyLimit: NS, models: "Grok Imagine (image to video)", time: NS },
  { id: "imagine-grok-net", name: "imagine-grok.net", url: "https://imagine-grok.net/", family: "grok", dailyLimit: NS, models: "Grok Imagine", time: NS },
  { id: "pavoai", name: "Pavo AI", url: "https://pavoai.app/", family: "seedance", dailyLimit: "Free plan with starter credits (amount not stated); free exports are 720p with a watermark", models: "Seedance 2.5 Draft (it also lists Nano Banana and GPT Image)", time: "4 to 30 s clips; a 5 s 480p clip used 116 credits", note: "Sign in with email or Google to get the free credits. Use pavoai.app: pavoai.com is a different company." },
];
