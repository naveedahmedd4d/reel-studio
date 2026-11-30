import { readFileSync } from "node:fs";
import path from "node:path";
import { getDb } from "../../../../../db/client";
import { getReelBySlug, latestJson } from "../../../../../db/queries";
import { scripts } from "../../../../../db/schema";
import { dataDir, handle, slugParam } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";
import { narrationFor, narratorLines, textHash, voiceFor } from "../../../../../narration/lines";
import { readManifest } from "../../../../../narration/manifest";
import { scriptSchema } from "../../../../../schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The narrator's lines and, for each, whether its voice is made and still matches the words and voice setting. */
export function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    const { db } = getDb();
    const reel = await getReelBySlug(db, slug).catch(() => { throw new HttpError(404, "reel not found"); });
    const script = scriptSchema.safeParse(await latestJson(db, scripts, reel.id));
    if (!script.success) return Response.json({ lines: [] });
    const book = JSON.parse(readFileSync(path.join(dataDir(), "characters.json"), "utf8")) as Parameters<typeof voiceFor>[0];
    const manifest = readManifest(dataDir(), slug);
    const lines = narratorLines(script.data).map((line) => {
      try {
        const { lang, text } = narrationFor(line);
        const item = manifest.items[line.id];
        const state = !item ? "missing" : item.hash === textHash(text, voiceFor(book, lang)) ? "ready" : "changed";
        return { id: line.id, lang, text, state, key: item?.key ?? null, durationSec: item?.durationSec ?? null, error: null };
      } catch (e) {
        return { id: line.id, lang: line.language, text: "", state: "error", key: null, durationSec: null, error: e instanceof Error ? e.message : "cannot read this line" };
      }
    });
    return Response.json({ lines });
  });
}
