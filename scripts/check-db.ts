/** Print row counts and the reel list. Usage: npx tsx scripts/check-db.ts */
import { sql } from "drizzle-orm";
import { connect } from "../src/db/client";

async function main() {
  const { db, pool } = connect();
  for (const t of ["reels", "scripts", "clips", "timelines", "files", "jobs"]) {
    const r = await db.execute(sql.raw(`select count(*)::int as n from ${t}`));
    console.log(t, r.rows[0]);
  }
  console.log((await db.execute(sql`select slug, state, audio_source from reels order by slug`)).rows);
  console.log(
    (await db.execute(sql`select r.slug, c.slot, c.status from clips c join reels r on r.id = c.reel_id where c.status = 'missing'`)).rows,
  );
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
