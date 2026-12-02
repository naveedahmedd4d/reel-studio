import { finishRouting, routeJob } from "../../../../worker/cloud-guard";
import { getApifyToken, refreshLlmRuntime } from "../../../../llm/runtime";
import { z } from "zod";
import { getDb } from "../../../../db/client";
import { handle } from "../../../../lib/api";
import { HttpError } from "../../../../lib/security";
import { queueRun } from "../../../../viral/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** "Run now": queue one paid run for a platform, using its saved settings. */
export function POST(req: Request) {
  return handle(req, async () => {
    const { platform } = z.object({ platform: z.enum(["instagram", "tiktok"]) }).parse(await req.json().catch(() => ({})));
    await refreshLlmRuntime(getDb().db);
    if (!getApifyToken()) throw new HttpError(400, "No Apify token yet. Add it in Settings first.");
    const route = await routeJob(getDb().db, "viral_run");
    const id = await queueRun(getDb().db, platform);
    if (id === null) throw new HttpError(409, "a run for this platform is already waiting or running");
    await finishRouting(getDb().db, id, "viral_run", route);
    return Response.json({ id }, { status: 201 });
  });
}
