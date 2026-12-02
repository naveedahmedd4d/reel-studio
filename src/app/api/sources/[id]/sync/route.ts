import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../../../../../db/client";
import { jobs, sources } from "../../../../../db/schema";
import { enqueue } from "../../../../../jobs/queue";
import { handle } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";
import { cloudGuard } from "../../../../../worker/cloud-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(req, async () => {
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id)) throw new HttpError(400, "invalid id");
    const { db } = getDb();
    await cloudGuard(db, "sync_source");
    const [s] = await db.select().from(sources).where(eq(sources.id, id));
    if (!s) throw new HttpError(404, "source not found");
    const busy = await db.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.type, "sync_source"), inArray(jobs.status, ["queued", "running"]), sql`${jobs.payload}->>'sourceId' = ${String(id)}`));
    if (busy.length) throw new HttpError(409, "already syncing");
    return Response.json({ id: await enqueue(db, "sync_source", { sourceId: id }) }, { status: 201 });
  });
}
