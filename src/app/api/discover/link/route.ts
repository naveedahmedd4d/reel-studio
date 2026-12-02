import { z } from "zod";
import { getDb } from "../../../../db/client";
import { enqueue } from "../../../../jobs/queue";
import { handle } from "../../../../lib/api";
import { detectPlatform } from "../../../../discover/normalize";
import { HttpError } from "../../../../lib/security";
import { finishRouting, routeJob } from "../../../../worker/cloud-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Paste a video link: the worker reads its details and lists it in the feed. */
export function POST(req: Request) {
  return handle(req, async () => {
    const { url } = z.object({ url: z.string().trim().url().max(500) }).parse(await req.json());
    if (!/^https?:/.test(url) || !detectPlatform(url)) throw new HttpError(400, "paste a full http(s) link");
    const { db } = getDb();
    const route = await routeJob(db, "fetch_link");
    const id = await enqueue(db, "fetch_link", { url });
    await finishRouting(db, id, "fetch_link", route);
    return Response.json({ id }, { status: 201 });
  });
}
