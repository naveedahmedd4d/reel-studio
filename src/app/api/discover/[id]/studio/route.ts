import { and, eq } from "drizzle-orm";
import { getDb } from "../../../../../db/client";
import { candidates } from "../../../../../db/schema";
import { handle } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** "Add to My Studio": the video leaves the feed and shows up in the studio list. */
export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(req, async () => {
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id)) throw new HttpError(400, "invalid id");
    const done = await getDb().db.update(candidates).set({ status: "studio" }).where(and(eq(candidates.id, id), eq(candidates.status, "new"))).returning({ id: candidates.id });
    if (!done.length) throw new HttpError(404, "this video is not in the feed any more");
    return Response.json({ ok: true });
  });
}
