import { eq } from "drizzle-orm";
import { getDb } from "../../../../../db/client";
import { candidates } from "../../../../../db/schema";
import { handle } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(req, async () => {
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id)) throw new HttpError(400, "invalid id");
    await getDb().db.update(candidates).set({ status: "dismissed" }).where(eq(candidates.id, id));
    return Response.json({ ok: true });
  });
}
