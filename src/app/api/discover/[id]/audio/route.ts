import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../../../../../db/client";
import { candidates, jobs } from "../../../../../db/schema";
import { isDownloadableUrl, savedAudioKey } from "../../../../../discover/audio";
import { enqueue } from "../../../../../jobs/queue";
import { dataDir, handle } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";
import { finishRouting, routeJob } from "../../../../../worker/cloud-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** "Download voice": the worker saves just the audio of this video as an MP3 in the data folder's audio folder. */
export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(req, async () => {
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id)) throw new HttpError(400, "invalid id");
    const { db } = getDb();
    const route = await routeJob(db, "download_audio");
    const [c] = await db.select().from(candidates).where(eq(candidates.id, id));
    if (!c) throw new HttpError(404, "video not found");
    if (!isDownloadableUrl(c.url)) throw new HttpError(400, "this item has no web link to download from");
    if (savedAudioKey(dataDir(), c.platform, c.platformVideoId)) throw new HttpError(409, "the voice of this video is already saved");
    const busy = await db.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.type, "download_audio"), inArray(jobs.status, ["queued", "running"]), sql`${jobs.payload}->>'candidateId' = ${String(id)}`));
    if (busy.length) throw new HttpError(409, "the voice of this video is already being downloaded");
    const jobId = await enqueue(db, "download_audio", { candidateId: id });
    await finishRouting(db, jobId, "download_audio", route);
    return Response.json({ id: jobId }, { status: 201 });
  });
}
