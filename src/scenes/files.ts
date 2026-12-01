import type { Files } from "../files";
import { SLUG_RE } from "../lib/security";

const SCENE_FILE = /^G\d+\.(jpg|jpeg|png|webp)$/;

/** `G3.png`: a scene's number and a picture extension in lower case. Nothing else is ever stored or served from the scenes folder. */
export const isSceneFileName = (name: string): boolean => SCENE_FILE.test(name);

function sceneDir(slug: string): string {
  if (!SLUG_RE.test(slug)) throw new Error("invalid reel name");
  return `projects/${slug}/scenes/`;
}

export function sceneImageKey(slug: string, fileName: string): string {
  if (!SLUG_RE.test(slug)) throw new Error("invalid reel name");
  if (!isSceneFileName(fileName)) throw new Error(`invalid scene picture name: ${fileName}`);
  return `projects/${slug}/scenes/${fileName}`;
}

/** Each scene's picture by slot (`G1` -> `projects/<slug>/scenes/G1.png`). If a scene has more than one file, the newest wins. */
export async function listSceneImages(files: Files, slug: string): Promise<Record<string, string>> {
  const dir = sceneDir(slug);
  const best = new Map<string, { file: string; mtime: number }>();
  for (const o of await files.list(dir)) {
    const file = o.key.slice(dir.length);
    if (!isSceneFileName(file)) continue;
    const slot = file.split(".")[0]!;
    const mtime = o.modifiedMs;
    if (!best.has(slot) || mtime > best.get(slot)!.mtime) best.set(slot, { file, mtime });
  }
  return Object.fromEntries([...best].map(([slot, { file }]) => [slot, `projects/${slug}/scenes/${file}`]));
}

/** After saving `keep` for a scene, remove its older pictures that have another extension. */
export async function removeOtherSceneImages(files: Files, slug: string, slot: string, keep: string): Promise<void> {
  const dir = sceneDir(slug);
  const stale = (await files.list(dir)).map((o) => o.key).filter((k) => {
    const file = k.slice(dir.length);
    return isSceneFileName(file) && file.split(".")[0] === slot && file !== keep;
  });
  if (stale.length) await files.remove(stale);
}

/** What kind of picture these first bytes are, or null. A file is only kept as a scene picture if this recognises it. */
export function sniffImage(head: Uint8Array): "png" | "jpg" | "webp" | null {
  const is = (offset: number, bytes: number[]) => bytes.every((b, i) => head[offset + i] === b);
  if (is(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (is(0, [0xff, 0xd8, 0xff])) return "jpg";
  if (is(0, [0x52, 0x49, 0x46, 0x46]) && is(8, [0x57, 0x45, 0x42, 0x50])) return "webp";
  return null;
}
