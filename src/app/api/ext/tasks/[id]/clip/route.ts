import path from "node:path";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../../../../../../db/client";
import { generationTasks, jobs, reels } from "../../../../../../db/schema";
import { enqueue } from "../../../../../../jobs/queue";
import { dataDir, saveStream } from "../../../../../../lib/api";
import { handleExt } from "../../../../../../lib/ext";
import { HttpError } from "../../../../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The finished clip. It is saved as G<n>.mp4 in the reel's incoming folder; when no tasks are left, the clip check is queued. */
export function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handleExt(req, async () => {
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id)) throw new HttpError(400, "invalid id");
    const { db } = getDb();
    const [row] = await db.select({ task: generationTasks, slug: reels.slug }).from(generationTasks).innerJoin(reels, eq(reels.id, generationTasks.reelId)).where(eq(generationTasks.id, id));
    if (!row) throw new HttpError(404, "task not found");
    if (!/^G\d+$/.test(row.task.slot)) throw new HttpError(400, "bad slot");
    const key = `projects/${row.slug}/incoming/${row.task.slot}.mp4`;
    const bytes = await saveStream(req, path.join(dataDir(), key), 500_000_000);
    await db.update(generationTasks).set({ status: "done", clipKey: key, blockedReason: null, updatedAt: sql`now()` }).where(eq(generationTasks.id, id));

    const left = await db.select({ id: generationTasks.id }).from(generationTasks)
      .where(and(eq(generationTasks.reelId, row.task.reelId), inArray(generationTasks.status, ["queued", "opening", "uploading_refs", "submitting", "generating", "downloading"])));
    if (!left.length) {
      const busy = await db.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.reelId, row.task.reelId), eq(jobs.type, "ingest_clips"), inArray(jobs.status, ["queued", "running"])));
      if (!busy.length) await enqueue(db, "ingest_clips", { reelSlug: row.slug, folder: `projects/${row.slug}/incoming` }, row.task.reelId);
    }
    return Response.json({ ok: true, bytes, key });
  });
}
