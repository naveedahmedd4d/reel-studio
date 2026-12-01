import type { Script } from "../schemas";
import { sceneImagePrompt } from "./prompts";

export interface SceneCard {
  slot: string;
  character: string;
  /** What to give the image tool. */
  prompt: string;
  /** The character photos to attach to it (none for a narrated scene). */
  photos: { character: string; key: string; fileName: string }[];
  /** The scene's picture once it has been uploaded (a key under DATA_DIR), else null. */
  image: string | null;
}

/** One card per scene for the "scene pictures" step. */
export function sceneCards(script: Script, opts: { characterImages: Record<string, string>; sceneImages: Record<string, string> }): SceneCard[] {
  return script.clips.map((c) => {
    const line = script.lines.find((l) => l.id === c.lineIds[0]);
    const character = line?.character ?? "";
    const listed = c.references.map((r) => ({ character: r.character, key: r.image }));
    const own = opts.characterImages[character];
    const photos = (character === "narrator" ? [] : listed.length ? listed : own ? [{ character, key: own }] : [])
      .map((p) => ({ ...p, fileName: p.key.split("/").pop() ?? p.key }));
    return { slot: c.slot, character, prompt: sceneImagePrompt(c, { character, motion: line?.motion }, script.format), photos, image: opts.sceneImages[c.slot] ?? null };
  });
}
