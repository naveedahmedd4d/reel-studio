import { closeSync, openSync, readSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { getDb } from "../../../../../db/client";
import { getReelBySlug, latestJson } from "../../../../../db/queries";
import { scripts } from "../../../../../db/schema";
import { dataDir, handle, saveStream, slugParam } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";
import { isSceneFileName, removeOtherSceneImages, sceneImageKey, sniffImage } from "../../../../../scenes/files";
import { scriptSchema } from "../../../../../schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BYTES = 15_000_000;
const KIND_OF_EXT: Record<string, string> = { png: "png", jpg: "jpg", jpeg: "jpg", webp: "webp" };

async function reelOr404(slug: string) {
  const { db } = getDb();
  const reel = await getReelBySlug(db, slug).catch(() => { throw new HttpError(404, "reel not found"); });
  return { db, reel };
}

function firstBytes(file: string): Uint8Array {
  const fd = openSync(file, "r");
  try {
    const buf = Buffer.alloc(12);
    return buf.subarray(0, readSync(fd, buf, 0, 12, 0));
  } finally {
    closeSync(fd);
  }
}

/** Save one scene picture as `G<n>.<png|jpg|webp>`. Only a real picture of that type, for a scene the script has, replaces what was there. */
export function PUT(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    const { db, reel } = await reelOr404(slug);
    const name = new URL(req.url).searchParams.get("name") ?? "";
    if (!isSceneFileName(name)) throw new HttpError(400, "the file name must look like G1.png (G, a scene number, then png, jpg or webp)");
    const slot = name.split(".")[0]!;
    const script = scriptSchema.safeParse(await latestJson(db, scripts, reel.id));
    if (!script.success || !script.data.clips.some((c) => c.slot === slot)) throw new HttpError(400, `the script has no scene ${slot}`);

    const dest = path.join(dataDir(), sceneImageKey(slug, name));
    const incoming = `${dest}.incoming`; // not a scene file name, so it is never listed or served
    try {
      const bytes = await saveStream(req, incoming, MAX_BYTES);
      const kind = sniffImage(firstBytes(incoming));
      if (!kind || kind !== KIND_OF_EXT[name.split(".")[1]!]) throw new HttpError(400, "that file is not a real png, jpg or webp picture");
      renameSync(incoming, dest);
      removeOtherSceneImages(dataDir(), slug, slot, name);
      return Response.json({ name, bytes });
    } finally {
      rmSync(incoming, { force: true });
    }
  });
}

/** Remove a scene's picture (`?slot=G1`). The clip card then goes back to using only the character photos. */
export function DELETE(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    await reelOr404(slug);
    const slot = new URL(req.url).searchParams.get("slot") ?? "";
    if (!/^G\d+$/.test(slot)) throw new HttpError(400, "slot looks like G1");
    removeOtherSceneImages(dataDir(), slug, slot, "");
    return Response.json({ ok: true });
  });
}
