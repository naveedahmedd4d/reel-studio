import { z } from "zod";
import { getDb } from "../../../../../db/client";
import { getReelBySlug } from "../../../../../db/queries";
import { files } from "../../../../../files";
import { handle, slugParam } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";
import { MAX_TRANSCRIPT_TEXT, readTranscript, saveTranscript } from "../../../../../transcript/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  text: z.string().min(1, "paste or upload some text first").max(MAX_TRANSCRIPT_TEXT * 2, "the text is too long"),
  kind: z.enum(["pasted", "uploaded"]).default("pasted"),
});

async function assertReel(slug: string) {
  await getReelBySlug(getDb().db, slug).catch(() => { throw new HttpError(404, "reel not found"); });
}

/** The saved transcript (the story's text) and where it came from. */
export function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    await assertReel(slug);
    return Response.json(await readTranscript(files(), slug));
  });
}

/** Save pasted or uploaded text (plain text, SRT or VTT) as the transcript. The old one is kept as a backup. */
export function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    const { text, kind } = body.parse(await req.json());
    await assertReel(slug);
    try {
      return Response.json(await saveTranscript(files(), slug, text, { kind }), { status: 201 });
    } catch (e) {
      throw new HttpError(400, e instanceof Error ? e.message : "could not save the text");
    }
  });
}
