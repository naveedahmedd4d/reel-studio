import { sql } from "drizzle-orm";
import { getDb } from "../../../../db/client";
import { startedToday } from "../../../../gen/store";
import { handleExt } from "../../../../lib/ext";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAILY_CAP = Number(process.env.GEN_DAILY_CAP ?? 10);

/** Give the extension the next queued task (one at a time) and mark it started. Honors the daily cap. */
export function GET(req: Request) {
  return handleExt(req, async () => {
    const { db } = getDb();
    const busy = await db.execute(sql`select 1 from generation_tasks where status in ('opening','uploading_refs','submitting','generating','downloading') limit 1`);
    if (busy.rows.length) return Response.json({ task: null, reason: "busy" });
    if ((await startedToday()) >= DAILY_CAP) return Response.json({ task: null, reason: "daily_cap", cap: DAILY_CAP });
    const res = await db.execute(sql`
      update generation_tasks set status = 'opening', attempts = attempts + 1, blocked_reason = null, updated_at = now()
      where id = (select id from generation_tasks where status = 'queued' order by id for update skip locked limit 1)
      returning id, reel_id as "reelId", slot, prompt, reference_keys as "referenceKeys", settings`);
    const row = res.rows[0] as { id: number; reelId: number; slot: string; prompt: string; referenceKeys: string[]; settings: unknown } | undefined;
    if (!row) return Response.json({ task: null, reason: "empty" });
    const slug = ((await db.execute(sql`select slug from reels where id = ${row.reelId}`)).rows[0] as { slug: string }).slug;
    return Response.json({ task: { id: row.id, reelSlug: slug, slot: row.slot, prompt: row.prompt, settings: row.settings, references: row.referenceKeys.map((k) => ({ key: k, name: k.split("/").pop() })) } });
  });
}
