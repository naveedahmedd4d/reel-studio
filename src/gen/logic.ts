import { timingSafeEqual } from "node:crypto";
import type { Script } from "../schemas";

/** The VidoGrid checklist from the plan: the extension sets these before pressing Generate. */
export const DEFAULT_SETTINGS = { model: "Grok Imagine Video 1.5", aspect: "9:16", resolution: "720p", durationSec: 6, audio: true } as const;

export interface NewTask {
  slot: string;
  prompt: string;
  referenceKeys: string[];
  settings: typeof DEFAULT_SETTINGS;
}

/** One generation task per clip that still needs making. */
export function buildTasks(
  script: Script,
  skip: { ready: Set<string>; active: Set<string> },
  only?: string[],
): NewTask[] {
  return script.clips.flatMap((c) => {
    if (skip.ready.has(c.slot) || skip.active.has(c.slot) || (only && !only.includes(c.slot))) return [];
    const line = script.lines.find((l) => l.id === c.lineIds[0]);
    const spoken = line?.text.roman ?? line?.text.en ?? line?.text.ur ?? "";
    const prompt = c.prompt?.trim() ||
      `Animate this character in a Pixar-style cartoon. ${line?.motion ?? ""} The character is talking, mouth moving as if saying "${spoken}". Keep the face, outfit and background identical to the image. Vertical 9:16. No text, no subtitles, no music.`.replace(/\s+/g, " ");
    return [{ slot: c.slot, prompt, referenceKeys: c.references.map((r) => r.image), settings: DEFAULT_SETTINGS }];
  });
}

/** Constant-time check of `Authorization: Bearer <token>`. Empty configured token never matches. */
export function checkToken(header: string | null, expected: string): boolean {
  if (!expected || !header?.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice(7));
  const want = Buffer.from(expected);
  return given.length === want.length && given.length > 0 && timingSafeEqual(given, want);
}

const MAX_IMAGE_BYTES = 3_000_000;

/** Screenshots arrive as data URLs. Only png or jpeg, and not huge. */
export function parseImageDataUrl(dataUrl: string): Buffer | null {
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return null;
  const buf = Buffer.from(m[2]!, "base64");
  return buf.length > 0 && buf.length <= MAX_IMAGE_BYTES ? buf : null;
}
