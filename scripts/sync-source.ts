/**
 * Run one followed source's sync right now, in this process, without the worker (same code the worker runs).
 * Writes the videos it finds to the feed, exactly like pressing Sync on /discover.
 *   npm run sync:source -- trending:PK        (a followed source's handle, e.g. trending:PK or @GeoNews)
 *   npm run sync:source -- 7                  (or its id)
 */
import { and, eq } from "drizzle-orm";
import { connect } from "../src/db/client";
import { sources } from "../src/db/schema";
import { syncSource } from "../src/discover/run";

const arg = process.argv[2];
if (!arg) {
  console.error("usage: npm run sync:source -- <handle or id>   (e.g. trending:PK)");
  process.exit(1);
}

const { db, pool } = connect();
try {
  const where = /^\d+$/.test(arg) ? eq(sources.id, Number(arg)) : and(eq(sources.handle, arg.startsWith("trending:") ? arg.toUpperCase().replace(/^TRENDING:/, "trending:") : arg));
  const [src] = await db.select().from(sources).where(where);
  if (!src) throw new Error(`no followed source '${arg}'. Follow it on /discover first.`);
  await syncSource({
    job: { id: 0, type: "sync_source", reelId: null, payload: { sourceId: src.id }, attempts: 1 },
    log: async (line) => console.log(line),
    progress: async () => {},
  }, db);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await pool.end();
}
