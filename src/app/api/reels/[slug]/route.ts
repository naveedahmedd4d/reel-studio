import { getDb } from "../../../../db/client";
import { files } from "../../../../files";
import { handle, slugParam } from "../../../../lib/api";
import { deleteReel, renameReel } from "../../../../reels/manage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Rename a reel: `{ "title": "New name" }`. Only the display title changes, never the folder name. */
export function PATCH(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    const body = (await req.json().catch(() => ({}))) as { title?: unknown };
    const title = await renameReel(getDb().db, slug, body.title);
    return Response.json({ ok: true, title });
  });
}

/** Delete a reel. On disk its folder is moved to `.reel-studio-trash` inside the data folder; in the object store its files are erased. */
export function DELETE(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    return Response.json({ ok: true, ...(await deleteReel(getDb().db, slug, process.env.DATA_DIR ?? "", new Date(), files())) });
  });
}
