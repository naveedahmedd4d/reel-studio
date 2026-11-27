import { eq, sql } from "drizzle-orm";
import { getDb } from "../../../../../db/client";
import { getReelBySlug, latestJson } from "../../../../../db/queries";
import { reels, scripts } from "../../../../../db/schema";
import { handle, slugParam } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** "Approve script and continue": moves the reel on to making the clips. */
export function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    const { db } = getDb();
    const reel = await getReelBySlug(db, slug).catch(() => { throw new HttpError(404, "reel not found"); });
    if (!(await latestJson(db, scripts, reel.id))) throw new HttpError(400, "there is no script to approve yet");
    await db.update(reels).set({ state: "waiting_clips", updatedAt: sql`now()` }).where(eq(reels.id, reel.id));
    return Response.json({ ok: true });
  });
}
