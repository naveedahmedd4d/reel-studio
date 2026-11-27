import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../../../../../../db/client";
import { generationTasks, reels, TASK_STATUSES } from "../../../../../../db/schema";
import { parseImageDataUrl } from "../../../../../../gen/logic";
import { dataDir } from "../../../../../../lib/api";
import { handleExt } from "../../../../../../lib/ext";
import { HttpError } from "../../../../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  status: z.enum(TASK_STATUSES),
  reason: z.string().max(300).optional(),
  screenshot: z.string().max(6_000_000).optional(),
});

/** The extension reports each step. A blocked status should come with a reason and a screenshot of the tab. */
export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handleExt(req, async () => {
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id)) throw new HttpError(400, "invalid id");
    const input = body.parse(await req.json());
    const { db } = getDb();
    const [row] = await db.select({ task: generationTasks, slug: reels.slug }).from(generationTasks).innerJoin(reels, eq(reels.id, generationTasks.reelId)).where(eq(generationTasks.id, id));
    if (!row) throw new HttpError(404, "task not found");

    let screenshotKey = row.task.screenshotKey;
    if (input.screenshot) {
      const img = parseImageDataUrl(input.screenshot);
      if (!img) throw new HttpError(400, "screenshot must be a png or jpeg data URL under 3 MB");
      screenshotKey = `projects/${row.slug}/generation/task-${id}.png`;
      mkdirSync(path.join(dataDir(), path.dirname(screenshotKey)), { recursive: true });
      writeFileSync(path.join(dataDir(), screenshotKey), img);
    }
    await db.update(generationTasks).set({ status: input.status, blockedReason: input.reason ?? null, screenshotKey, updatedAt: sql`now()` }).where(eq(generationTasks.id, id));
    return Response.json({ ok: true });
  });
}
