import { getDb } from "../../../../../db/client";
import { getReelBySlug } from "../../../../../db/queries";
import { files } from "../../../../../files";
import { handle, slugParam } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";
import { formatOutline } from "../../../../../story/outline";
import { readOutline } from "../../../../../story/store";
import { readTranscript } from "../../../../../transcript/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The story outline (if one was made), as readable text, and whether there is story text to make one from. */
export function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    await getReelBySlug(getDb().db, slug).catch(() => { throw new HttpError(404, "reel not found"); });
    const outline = await readOutline(files(), slug);
    return Response.json({ title: outline?.title ?? null, outline: outline ? formatOutline(outline) : null, hasText: (await readTranscript(files(), slug)).text.length > 0 });
  });
}
