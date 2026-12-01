import type { Script, VideoFormat } from "../schemas";

/** What to set on the video site before pressing Generate. */
export const CLIP_SETTINGS = [
  { label: "Model", value: "Grok Imagine Video 1.5" },
  { label: "Aspect ratio", value: "9:16" },
  { label: "Resolution", value: "720p" },
  { label: "Length", value: "6s" },
  { label: "Audio", value: "On" },
] as const;

type Line = Script["lines"][number];

export interface ClipCard {
  slot: string;
  saveAs: string;
  character: string;
  language: "ur" | "en";
  line: { ur?: string; roman?: string; en?: string };
  motion: string;
  prompt: string;
  references: { n: number; label: string; character: string; key: string; fileName: string }[];
  status: string;
}

/**
 * The text to paste into the site. It makes sure the prompt names the attached pictures (@image1...),
 * contains the exact spoken words (Urdu script plus Roman Urdu, or English), and says vertical 9:16.
 */
const SCENE_START = "Start from @image1: keep its setting, look and composition.";

/** A narrated scene is only picture and ambient sound: no one speaks, so none of the narrator's words go in the prompt. */
function narratedScenePrompt(prompt: string | undefined, motion: string | undefined, format?: VideoFormat, scene?: boolean): string {
  let p = prompt?.trim() || `A cinematic scene. ${motion ?? ""}`.trim();
  if (scene && !/start from @image1/i.test(p)) p = `${SCENE_START} ${p}`;
  if (!/no one speaks/i.test(p)) p += " No one speaks. No text, no subtitles, no music.";
  if (format === "16:9") {
    p = p.replace(/vertical\s*9:16/gi, "horizontal 16:9").replace(/\b9:16\b/g, "16:9");
    if (!/16:9/.test(p)) p += " Horizontal 16:9.";
  } else if (!/9:16/.test(p)) p += " Vertical 9:16.";
  return p.replace(/\s+/g, " ").trim();
}

export function promptForCopy(prompt: string | undefined, line: Pick<Line, "language" | "text" | "motion">, refCount: number, format?: VideoFormat, opts: { narrator?: boolean; scene?: boolean } = {}): string {
  if (opts.narrator) return narratedScenePrompt(prompt, line.motion, format, opts.scene);
  let p = prompt?.trim() ||
    `Animate this cartoon character. ${line.motion ?? ""} The character is talking. Keep the face, outfit and background identical to the image. No text, no subtitles, no music.`.replace(/\s+/g, " ");
  if (opts.scene) {
    // @image1 is the scene's picture; the character photos follow it.
    if (!/start from @image1/i.test(p)) p = `${SCENE_START}${refCount > 1 ? ` Keep each character's face and outfit as in @image2${refCount > 2 ? " and the other pictures" : ""}.` : ""} ${p}`;
  } else if (refCount > 0 && !/@image1/i.test(p)) p = `Use @image1 as the character's face and outfit. ${p}`;
  const { ur, roman, en } = line.text;
  if (line.language === "ur") {
    const has = (ur && p.includes(ur)) || (roman && p.includes(roman));
    if (!has && (ur || roman)) p += ` The character says in Urdu: ${ur ? `"${ur}"` : ""}${ur && roman ? " " : ""}${roman ? `(Roman Urdu: ${roman})` : ""}.`;
  } else if (en && !p.includes(en)) {
    p += ` The character says: "${en}".`;
  }
  if (format === "16:9") {
    p = p.replace(/vertical\s*9:16/gi, "horizontal 16:9").replace(/\b9:16\b/g, "16:9");
    if (!/16:9/.test(p)) p += " Horizontal 16:9.";
  } else if (!/9:16/.test(p)) p += " Vertical 9:16.";
  return p.replace(/\s+/g, " ").trim();
}

export function clipCards(
  script: Script,
  opts: { characterImages: Record<string, string>; status: Record<string, string>; /** Each scene's own picture (slot -> key), put first among the pictures to attach. */ sceneImages?: Record<string, string> },
): ClipCard[] {
  return script.clips.map((c) => {
    const line = script.lines.find((l) => l.id === c.lineIds[0]);
    const listed = c.references.map((r) => ({ character: r.character, key: r.image }));
    const fallback = line && opts.characterImages[line.character] ? [{ character: line.character, key: opts.characterImages[line.character]! }] : [];
    const sceneKey = opts.sceneImages?.[c.slot];
    const refs = [...(sceneKey ? [{ character: "scene", key: sceneKey }] : []), ...(listed.length ? listed : fallback)].map((r, i) => ({ n: i + 1, label: `@image${i + 1}`, character: r.character, key: r.key, fileName: r.key.split("/").pop() ?? r.key }));
    return {
      slot: c.slot, saveAs: `${c.slot}.mp4`, character: line?.character ?? "", language: line?.language ?? "ur",
      line: line?.text ?? {}, motion: line?.motion ?? "",
      prompt: line ? promptForCopy(c.prompt, line, refs.length, script.format, { narrator: line.character === "narrator", scene: !!sceneKey }) : (c.prompt ?? ""),
      references: refs, status: opts.status[c.slot] ?? "missing",
    };
  });
}

/** Every prompt in one block, for pasting into notes. */
export function allPromptsText(cards: ClipCard[]): string {
  return cards
    .map((c) => `${c.slot} (save as ${c.saveAs})\nPictures, in order: ${c.references.map((r) => `${r.label} = ${r.fileName}`).join(", ") || "none"}\n${c.prompt}`)
    .join("\n\n");
}
