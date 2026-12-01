import path from "node:path";
import { getDb } from "../../../../../db/client";
import { files, reels } from "../../../../../db/schema";
import { eq, sql } from "drizzle-orm";
import { files as fileStore } from "../../../../../files";
import { dataDir, handle, saveStream, slugParam } from "../../../../../lib/api";
import { HttpError, safeFileName } from "../../../../../lib/security";
import { getReelBySlug } from "../../../../../db/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BYTES = 2_000_000_000;

/** Upload the viral video this reel is modelled on. The file is streamed to disk. */
export function PUT(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    if (fileStore().mode === "store") throw new HttpError(501, "this setup sends uploads straight to the file store; use the upload step");
    const { db } = getDb();
    const reel = await getReelBySlug(db, slug).catch(() => { throw new HttpError(404, "reel not found"); });
    const name = safeFileName(new URL(req.url).searchParams.get("name") ?? "original.mp4");
    const key = `projects/${slug}/original/${name}`;
    const bytes = await saveStream(req, path.join(dataDir(), key), MAX_BYTES);
    await db.update(reels).set({ originalKey: key, updatedAt: sql`now()` }).where(eq(reels.id, reel.id));
    await db.insert(files).values({ reelId: reel.id, kind: "original", key, bytes }).onConflictDoUpdate({ target: files.key, set: { bytes, reelId: reel.id } });
    return Response.json({ key, bytes });
  });
}
