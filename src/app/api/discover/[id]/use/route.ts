import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../../../../../db/client";
import { candidates, jobs } from "../../../../../db/schema";
import { enqueue } from "../../../../../jobs/queue";
import { handle } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";
import { cloudGuard } from "../../../../../worker/cloud-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** "Use as template": the worker downloads the video, creates a reel and starts analyzing it. */
export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(req, async () => {
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id)) throw new HttpError(400, "invalid id");
    const { db } = getDb();
    await cloudGuard(db, "download_video");
    const [c] = await db.select().from(candidates).where(eq(candidates.id, id));
    if (!c) throw new HttpError(404, "video not found");
    const busy = await db.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.type, "download_video"), inArray(jobs.status, ["queued", "running"]), sql`${jobs.payload}->>'candidateId' = ${String(id)}`));
    if (busy.length) throw new HttpError(409, "this video is already being downloaded");
    return Response.json({ id: await enqueue(db, "download_video", { candidateId: id }) }, { status: 201 });
  });
}
