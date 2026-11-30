import { eq, sql } from "drizzle-orm";
import { nextVersion } from "../db/queries";
import * as t from "../db/schema";
import type { Db } from "../jobs/queue";
import type { Script } from "../schemas";

/** Store a new script version for a reel, make sure each clip has a row, and mark the reel as scripted. Returns the version. */
export async function saveScript(db: Db, reelId: number, script: Script): Promise<number> {
  const version = await nextVersion(db, t.scripts, reelId);
  await db.insert(t.scripts).values({ reelId, version, json: script });
  for (const c of script.clips) {
    await db.insert(t.clips).values({ reelId, slot: c.slot, status: "missing" }).onConflictDoNothing();
  }
  await db.update(t.reels).set({ state: "scripted", updatedAt: sql`now()` }).where(eq(t.reels.id, reelId));
  return version;
}
