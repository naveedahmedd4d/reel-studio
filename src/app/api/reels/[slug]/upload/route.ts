import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../../../../../db/client";
import { getReelBySlug } from "../../../../../db/queries";
import { files as filesTable, reels } from "../../../../../db/schema";
import { files } from "../../../../../files";
import { handle, slugParam } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";
import { finishDirectUpload, startDirectUpload } from "../../../../../uploads/direct";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ step: z.enum(["start", "done"]), kind: z.enum(["clip", "original", "scene"]), name: z.string().min(1).max(200) });

/**
 * Direct-to-store uploads. `start` returns a short-lived link the browser sends the file to (or `{ direct: false }` when
 * this setup takes uploads through the app). `done` checks the file arrived and finishes it (database row for the original video).
 */
export function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    const { step, kind, name } = body.parse(await req.json());
    const { db } = getDb();
    const reel = await getReelBySlug(db, slug).catch(() => { throw new HttpError(404, "reel not found"); });
    if (step === "start") {
      const r = await startDirectUpload(files(), slug, kind, name);
      return Response.json(r ? { direct: true, url: r.url } : { direct: false });
    }
    const done = await finishDirectUpload(files(), slug, kind, name);
    if (kind === "original") {
      await db.update(reels).set({ originalKey: done.key, updatedAt: sql`now()` }).where(eq(reels.id, reel.id));
      await db.insert(filesTable).values({ reelId: reel.id, kind: "original", key: done.key, bytes: done.bytes }).onConflictDoUpdate({ target: filesTable.key, set: { bytes: done.bytes, reelId: reel.id } });
    }
    return Response.json(done);
  });
}
