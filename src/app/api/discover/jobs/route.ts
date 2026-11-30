import { desc, inArray } from "drizzle-orm";
import { getDb } from "../../../../db/client";
import { jobs } from "../../../../db/schema";
import { handle } from "../../../../lib/api";
import { workerOnline } from "../../../../lib/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Activity for the feed: link reads, channel syncs and downloads (jobs that belong to no reel). */
export function GET(req: Request) {
  return handle(req, async () => {
    const { db } = getDb();
    const rows = await db.select().from(jobs).where(inArray(jobs.type, ["fetch_link", "sync_source", "download_video", "download_audio", "voice_script", "voice_reel", "viral_run"])).orderBy(desc(jobs.id)).limit(8);
    return Response.json({ worker: await workerOnline(), jobs: rows });
  });
}
