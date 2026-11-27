/** analyze -> write_script on a temporary reel, using a finished video as the "original".
 *  Makes one real Claude CLI call. Removes its own rows and files afterwards. */
import assert from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { connect } from "../src/db/client";
import { assertNoWorker } from "./lib/no-worker";
import { beats, clips, reels, scripts } from "../src/db/schema";
import { enqueue } from "../src/jobs/queue";
import { scriptSchema } from "../src/schemas";
import { runOnce } from "../src/worker/run";

const SLUG = "smoke-pipeline";

async function main() {
  const { db, pool } = connect();
  await assertNoWorker(db);
  const data = process.env.DATA_DIR ?? "";
  try {
    const [reel] = await db.insert(reels).values({ slug: SLUG, title: "Smoke test", language: "en", originalKey: "projects/pizza-night/clips/scene03.mp4" })
      .returning({ id: reels.id });
    const id = reel!.id;

    await enqueue(db, "analyze", { reelSlug: SLUG }, id);
    assert.equal(await runOnce(db, "smoke"), "done");
    const [b] = await db.select().from(beats).where(eq(beats.reelId, id));
    const nBeats = (b!.json as { beats: unknown[] }).beats.length;
    assert.ok(nBeats > 0, "beats were created");
    console.log(`ok: analyze made ${nBeats} beat(s)`);
    const [after] = await db.select().from(reels).where(eq(reels.id, id));
    assert.equal(after!.language, "ur", "an Urdu clip must switch the reel language to ur");
    assert.ok(existsSync(path.join(data, "projects", SLUG, "transcript.txt")), "transcript.txt written for the copy check");
    console.log("ok: language detected as Urdu, transcript saved");

    await enqueue(db, "write_script", { reelSlug: SLUG, characters: ["naveed", "amina"] }, id);
    assert.equal(await runOnce(db, "smoke"), "done");
    const [s] = await db.select().from(scripts).where(eq(scripts.reelId, id));
    const script = scriptSchema.parse(s!.json);
    const [r] = await db.select().from(reels).where(eq(reels.id, id));
    assert.equal(r!.state, "scripted");
    assert.equal((await db.select().from(clips).where(eq(clips.reelId, id))).length, script.clips.length);
    console.log(`ok: write_script made ${script.lines.length} line(s), ${script.clips.length} clip slot(s)`);
    console.log(script.lines.map((l) => `  ${l.character}: ${l.text.en ?? l.text.roman}`).join("\n"));
    console.log("ALL PASS");
  } finally {
    await db.delete(reels).where(eq(reels.slug, SLUG)); // cascades to beats, scripts, clips, jobs, files
    rmSync(path.join(data, "projects", SLUG), { recursive: true, force: true });
    await pool.end();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
