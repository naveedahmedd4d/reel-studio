import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../../../../../db/client";
import { getReelBySlug, latestJson } from "../../../../../db/queries";
import { clips, generationTasks, scripts } from "../../../../../db/schema";
import { ACTIVE, listTasks } from "../../../../../gen/store";
import { buildTasks } from "../../../../../gen/logic";
import { handle, slugParam } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";
import { scriptSchema } from "../../../../../schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    const reel = await getReelBySlug(getDb().db, slug).catch(() => { throw new HttpError(404, "reel not found"); });
    return Response.json({ tasks: await listTasks({ reelId: reel.id }) });
  });
}

const body = z.object({ only: z.array(z.string().regex(/^G\d+$/)).optional() });

/** Queue one task per clip that is still missing. The extension picks them up one at a time. */
export function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    const { only } = body.parse(await req.json().catch(() => ({})));
    const { db } = getDb();
    const reel = await getReelBySlug(db, slug).catch(() => { throw new HttpError(404, "reel not found"); });
    const scriptJson = await latestJson(db, scripts, reel.id);
    if (!scriptJson) throw new HttpError(400, "write the script first");
    const script = scriptSchema.parse(scriptJson);
    const ready = new Set((await db.select().from(clips).where(eq(clips.reelId, reel.id))).filter((c) => c.status === "ready").map((c) => c.slot));
    const active = new Set((await db.select().from(generationTasks).where(and(eq(generationTasks.reelId, reel.id), inArray(generationTasks.status, [...ACTIVE, "needs_login", "needs_captcha", "needs_human", "out_of_credits"])))).map((r) => r.slot));
    const tasks = buildTasks(script, { ready, active }, only);
    if (!tasks.length) throw new HttpError(409, "nothing to generate: every clip is ready or already queued");
    await db.insert(generationTasks).values(tasks.map((t) => ({ reelId: reel.id, slot: t.slot, prompt: t.prompt, referenceKeys: t.referenceKeys, settings: t.settings })));
    return Response.json({ queued: tasks.map((t) => t.slot) }, { status: 201 });
  });
}
