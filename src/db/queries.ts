import { desc, eq } from "drizzle-orm";
import type { Db } from "../jobs/queue";
import * as t from "./schema";

export async function getReelBySlug(db: Db, slug: string) {
  const [reel] = await db.select().from(t.reels).where(eq(t.reels.slug, slug));
  if (!reel) throw new Error(`reel '${slug}' not found`);
  return reel;
}

/** Next version number for a versioned table (beats or scripts). */
export async function nextVersion(db: Db, table: typeof t.beats | typeof t.scripts, reelId: number): Promise<number> {
  const [row] = await db.select({ v: table.version }).from(table).where(eq(table.reelId, reelId)).orderBy(desc(table.version)).limit(1);
  return (row?.v ?? 0) + 1;
}

export async function latestJson(db: Db, table: typeof t.beats | typeof t.scripts, reelId: number): Promise<unknown | null> {
  const [row] = await db.select({ json: table.json }).from(table).where(eq(table.reelId, reelId)).orderBy(desc(table.version)).limit(1);
  return row?.json ?? null;
}
