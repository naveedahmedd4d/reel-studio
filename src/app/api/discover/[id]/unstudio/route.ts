import { and, eq } from "drizzle-orm";
import { getDb } from "../../../../../db/client";
import { candidates } from "../../../../../db/schema";
import { handle } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** "Remove" from My Studio: back to the feed. A video that already became a reel stays. */
export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(req, async () => {
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id)) throw new HttpError(400, "invalid id");
    const done = await getDb().db.update(candidates).set({ status: "new" }).where(and(eq(candidates.id, id), eq(candidates.status, "studio"))).returning({ id: candidates.id });
    if (!done.length) throw new HttpError(409, "only videos that are not a reel yet can be removed");
    return Response.json({ ok: true });
  });
}
