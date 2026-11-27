import { eq } from "drizzle-orm";
import { getDb } from "../../../../../db/client";
import { generationTasks } from "../../../../../db/schema";
import { handleExt } from "../../../../../lib/ext";
import { HttpError } from "../../../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Current status of a task. A blocked task flips to `opening` when you press Resume in the app. */
export function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handleExt(req, async () => {
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id)) throw new HttpError(400, "invalid id");
    const [t] = await getDb().db.select({ status: generationTasks.status }).from(generationTasks).where(eq(generationTasks.id, id));
    if (!t) throw new HttpError(404, "task not found");
    return Response.json({ status: t.status });
  });
}
