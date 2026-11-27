/** Delete a reel's database rows and its folder under DATA_DIR/projects.
 *  Usage: npm run reel:delete -- <slug> --yes   (never touches DATA_DIR/out or your old projects' JSON) */
import { rmSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { connect } from "../src/db/client";
import { reels } from "../src/db/schema";
import { SLUG_RE } from "../src/lib/security";

async function main() {
  const [slug, flag] = process.argv.slice(2);
  if (!slug || !SLUG_RE.test(slug) || flag !== "--yes") {
    console.error("usage: npm run reel:delete -- <slug> --yes");
    process.exit(1);
  }
  const { db, pool } = connect();
  const gone = await db.delete(reels).where(eq(reels.slug, slug)).returning({ id: reels.id }); // cascades to everything else
  rmSync(path.join(process.env.DATA_DIR ?? "", "projects", slug), { recursive: true, force: true });
  console.log(gone.length ? `deleted reel '${slug}' and projects/${slug}` : `no reel '${slug}' in the database (folder removed if present)`);
  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
