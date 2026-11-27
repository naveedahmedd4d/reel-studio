import { eq, sql } from "drizzle-orm";
import { getDb } from "../../../../../db/client";
import { generationTasks } from "../../../../../db/schema";
import { handle } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ATTEMPTS = 3;

/**
 * resume: you fixed the block in the tab. The task becomes `opening`, which tells the waiting extension to check the page again.
 * retry: put a failed or blocked task back in the queue (at most 3 attempts, since each try can cost credits).
 * cancel: stop for good.
 */
export function POST(req: Request, ctx: { params: Promise<{ id: string; action: string }> }) {
  return handle(req, async () => {
    const p = await ctx.params;
    const id = Number(p.id);
    if (!Number.isInteger(id)) throw new HttpError(400, "invalid id");
    const { db } = getDb();
    const [t] = await db.select().from(generationTasks).where(eq(generationTasks.id, id));
    if (!t) throw new HttpError(404, "task not found");
    const set = (status: string, reason: string | null) => db.update(generationTasks).set({ status, blockedReason: reason, updatedAt: sql`now()` }).where(eq(generationTasks.id, id));
    if (p.action === "resume") await set("opening", null);
    else if (p.action === "retry") {
      if (t.attempts >= MAX_ATTEMPTS) throw new HttpError(409, `already tried ${t.attempts} times; each try can cost credits`);
      await set("queued", null);
    } else if (p.action === "cancel") await set("failed", "cancelled");
    else throw new HttpError(404, "unknown action");
    return Response.json({ ok: true });
  });
}
