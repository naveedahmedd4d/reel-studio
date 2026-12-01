import path from "node:path";
import { getDb } from "../../../../../db/client";
import { getReelBySlug } from "../../../../../db/queries";
import { files } from "../../../../../files";
import { dataDir, handle, saveStream, slugParam } from "../../../../../lib/api";
import { HttpError, safeFileName } from "../../../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BYTES = 500_000_000;

/** Upload one clip into the reel's `incoming` folder. The ingest_clips job matches and checks it. */
export function PUT(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    if (files().mode === "store") throw new HttpError(501, "this setup sends uploads straight to the file store; use the upload step");
    await getReelBySlug(getDb().db, slug).catch(() => { throw new HttpError(404, "reel not found"); });
    const name = safeFileName(new URL(req.url).searchParams.get("name") ?? "");
    const bytes = await saveStream(req, path.join(dataDir(), "projects", slug, "incoming", name), MAX_BYTES);
    return Response.json({ name, bytes });
  });
}
