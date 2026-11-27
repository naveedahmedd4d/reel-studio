import { desc, eq, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import * as t from "../db/schema";
import { scriptSchema, type Script } from "../schemas";

export interface ReelRow {
  slug: string;
  title: string | null;
  state: string;
  language: string;
  audioSource: string;
  clipsReady: number;
  clipsTotal: number;
  updatedAt: Date;
}

export async function listReels(): Promise<ReelRow[]> {
  const { db } = getDb();
  const res = await db.execute(sql`
    select r.slug, r.title, r.state, r.language, r.audio_source as "audioSource", r.updated_at as "updatedAt",
      count(c.id) filter (where c.status = 'ready')::int as "clipsReady", count(c.id)::int as "clipsTotal"
    from reels r left join clips c on c.reel_id = r.id
    group by r.id order by r.updated_at desc`);
  return res.rows as unknown as ReelRow[];
}

export async function workerOnline(): Promise<{ online: boolean; lastSeen: Date | null }> {
  const { db } = getDb();
  const [w] = await db.select().from(t.worker).orderBy(desc(t.worker.lastHeartbeat)).limit(1);
  const lastSeen = w?.lastHeartbeat ?? null;
  return { online: !!lastSeen && Date.now() - lastSeen.getTime() < 15_000, lastSeen };
}

export async function getReelDetail(slug: string) {
  const { db } = getDb();
  const [reel] = await db.select().from(t.reels).where(eq(t.reels.slug, slug));
  if (!reel) return null;
  const [script] = await db.select().from(t.scripts).where(eq(t.scripts.reelId, reel.id)).orderBy(desc(t.scripts.version)).limit(1);
  const clips = await db.select().from(t.clips).where(eq(t.clips.reelId, reel.id)).orderBy(t.clips.id);
  const timelines = await db.select({ lang: t.timelines.lang, version: t.timelines.version, json: t.timelines.json })
    .from(t.timelines).where(eq(t.timelines.reelId, reel.id));
  const parsed = script ? scriptSchema.safeParse(script.json) : null;
  return { reel, script: parsed?.success ? (parsed.data as Script) : null, clips, timelines };
}
