import { sql } from "drizzle-orm";
import type { Db } from "../../src/jobs/queue";

/** The smoke tests run jobs themselves. A live worker would grab them, so refuse to run while one is online. */
export async function assertNoWorker(db: Db): Promise<void> {
  const r = await db.execute(sql`select count(*)::int as n from worker where last_heartbeat > now() - interval '20 seconds'`);
  if ((r.rows[0] as { n: number }).n > 0) {
    console.error("A worker is running and would take this test's jobs. Stop it (Ctrl+C in its terminal), wait 20 s, then run the test again.");
    process.exit(2);
  }
}
