import type { Files } from "../files";
import { HttpError, SLUG_RE, safeFileName } from "../lib/security";
import { isSceneFileName, removeOtherSceneImages, sceneImageKey, sniffImage } from "../scenes/files";

export type UploadKind = "clip" | "original" | "scene";

export const MAX_BYTES: Record<UploadKind, number> = { clip: 500_000_000, original: 2_000_000_000, scene: 15_000_000 };
const PUT_TTL_SEC = 3600;
const SCENE_KIND: Record<string, string> = { png: "png", jpg: "jpg", jpeg: "jpg", webp: "webp" };

function plan(slug: string, kind: UploadKind, rawName: string): { key: string; temp: string } {
  if (!SLUG_RE.test(slug)) throw new HttpError(400, "invalid reel name");
  if (kind === "scene") {
    if (!isSceneFileName(rawName)) throw new HttpError(400, "the file name must look like G1.png (G, a scene number, then png, jpg or webp)");
    const key = sceneImageKey(slug, rawName);
    return { key, temp: `${key}.incoming` }; // not a scene file name, so it is never listed or served
  }
  const name = safeFileName(rawName);
  const key = `projects/${slug}/${kind === "clip" ? "incoming" : "original"}/${name}`;
  return { key, temp: key };
}

/**
 * Where the browser should send a file so it goes straight to the object store (a Vercel function accepts bodies of
 * only 4.5 MB). Null when the store cannot sign links: the browser then uploads through the app as before.
 */
export async function startDirectUpload(files: Files, slug: string, kind: UploadKind, name: string): Promise<{ url: string; key: string } | null> {
  const { temp } = plan(slug, kind, name);
  const url = await files.signedUrl(temp, "put", PUT_TTL_SEC, MAX_BYTES[kind]);
  return url ? { url, key: temp } : null;
}

/** After the browser's upload: check the file arrived (and, for a scene picture, that it is a real picture) and put it in its final place. */
export async function finishDirectUpload(files: Files, slug: string, kind: UploadKind, name: string): Promise<{ key: string; bytes: number }> {
  const { key, temp } = plan(slug, kind, name);
  if (kind !== "scene") {
    const found = (await files.list(key)).find((o) => o.key === key);
    if (!found) throw new HttpError(400, "the file was not uploaded");
    return { key, bytes: found.size };
  }
  const data = await files.readBytes(temp);
  if (!data) throw new HttpError(400, "the file was not uploaded");
  const kindOfPic = sniffImage(data.subarray(0, 12));
  if (!kindOfPic || kindOfPic !== SCENE_KIND[name.split(".")[1]!]) {
    await files.remove([temp]);
    throw new HttpError(400, "that file is not a real png, jpg or webp picture");
  }
  await files.writeBytes(key, data);
  await files.remove([temp]);
  await removeOtherSceneImages(files, slug, name.split(".")[0]!, name);
  return { key, bytes: data.length };
}
