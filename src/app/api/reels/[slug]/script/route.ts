import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../../../../../db/client";
import { getReelBySlug, latestJson } from "../../../../../db/queries";
import { reels, scripts } from "../../../../../db/schema";
import { handle, slugParam } from "../../../../../lib/api";
import { characterImages, listCharacterNames } from "../../../../../lib/data";
import { HttpError } from "../../../../../lib/security";
import { scriptSchema } from "../../../../../schemas";
import { MANUAL_SCRIPT_EXAMPLE, MANUAL_SCRIPT_MAX_CHARS, ManualScriptError, formatManualScript, parseManualScript } from "../../../../../script/manual";
import { saveScript } from "../../../../../script/save";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ text: z.string().min(1, "write or paste a script first").max(MANUAL_SCRIPT_MAX_CHARS, "the script is too long") });

async function reelOr404(slug: string) {
  const { db } = getDb();
  const reel = await getReelBySlug(db, slug).catch(() => { throw new HttpError(404, "reel not found"); });
  return { db, reel };
}

/** The current script as editable text (empty when there is none), plus an example and the characters you can use. */
export function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    const { db, reel } = await reelOr404(slug);
    const json = await latestJson(db, scripts, reel.id);
    const text = json ? formatManualScript(scriptSchema.parse(json)) : "";
    return Response.json({ text, example: MANUAL_SCRIPT_EXAMPLE, characters: listCharacterNames() });
  });
}

/** Save a hand-written script as the reel's next script version. Errors name the line to fix. */
export function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    const { text } = body.parse(await req.json());
    const { db, reel } = await reelOr404(slug);
    const images = await characterImages();
    const characters = Object.fromEntries((await listCharacterNames()).map((n) => [n, { image: images[n] }]));
    let script;
    try {
      script = parseManualScript(text, { characters, title: reel.title ?? slug });
    } catch (e) {
      if (e instanceof ManualScriptError) throw new HttpError(400, e.message);
      if (e instanceof Error) throw new HttpError(400, e.message);
      throw e;
    }
    const version = await saveScript(db, reel.id, script);
    if (script.language !== reel.language) await db.update(reels).set({ language: script.language, updatedAt: sql`now()` }).where(eq(reels.id, reel.id));
    return Response.json({ version, lines: script.lines.length, clips: script.clips.length }, { status: 201 });
  });
}
