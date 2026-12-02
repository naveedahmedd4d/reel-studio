import { getApifyToken } from "../llm/runtime";
import { and, eq, inArray, sql } from "drizzle-orm";
import { dataDir } from "../analyze/run";
import * as t from "../db/schema";
import { upsertCandidates } from "../discover/run";
import type { SocialPlatform } from "../discover/instagram";
import { enqueue, type Db } from "../jobs/queue";
import type { JobContext } from "../worker/handlers";
import { collectViral } from "./core";
import { estimate } from "./estimate";
import { isDue, loadSettings, recordRun } from "./settings";

/**
 * viral_run: one paid Apify run for one platform, with that platform's saved settings.
 * Failures are recorded and the job still finishes normally: a failed paid job must not be retried by the queue.
 */
export async function viralRun({ job, log }: JobContext, db: Db): Promise<void> {
  const { platform } = job.payload as { platform: SocialPlatform };
  const s = (await loadSettings(db)).find((x) => x.platform === platform);
  if (!s) throw new Error(`no settings for ${platform}`);
  const token = getApifyToken();
  if (!token) {
    await recordRun(db, platform, { status: "Apify token is not set", items: null, added: null });
    await log("no Apify token is set (add it in Settings), nothing was run");
    return;
  }
  const est = estimate(platform, s.hashtags.length, s.perHashtag);
  await log(`${platform}: ${s.hashtags.map((h) => `#${h}`).join(" ")}, ${s.perHashtag} each, at most ${est.items} items (about $${est.perRunUsd.toFixed(2)})`);
  try {
    const c = await collectViral({ platform, hashtags: s.hashtags, perHashtag: s.perHashtag, token, dataDir: dataDir() });
    const added = await upsertCandidates(db, c.ranked.map(({ perHour: _perHour, ...row }) => row), null);
    const status = c.unreadable ? "Apify answered but the items could not be read; see the raw file" : "ok";
    await recordRun(db, platform, { status, items: c.itemCount, added });
    await log(`${c.itemCount} item(s) from Apify, ${c.ranked.length} ranked, ${added} new in the feed. Saved ${c.listPath}`);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await recordRun(db, platform, { status: message, items: null, added: null });
    await log(`failed: ${message}`);
  }
}

/** Queue a run for every platform whose Auto is on and whose daily time has come (no token: nothing). Returns how many were queued. */
export async function enqueueDueViral(db: Db, now = new Date()): Promise<number> {
  if (!getApifyToken()) return 0;
  const due = (await loadSettings(db)).filter((s) => s.enabled && isDue(now, s.runHour, s.lastRunAt));
  let queued = 0;
  for (const s of due) if (await queueRun(db, s.platform)) queued++;
  return queued;
}

/** Queue one run unless that platform already has one waiting or running. Returns the job id, or null if it was already queued. */
export async function queueRun(db: Db, platform: SocialPlatform): Promise<number | null> {
  const busy = await db.select({ id: t.jobs.id }).from(t.jobs).where(and(
    eq(t.jobs.type, "viral_run"), inArray(t.jobs.status, ["queued", "running", "waiting_for_quota"]), sql`${t.jobs.payload}->>'platform' = ${platform}`));
  return busy.length ? null : enqueue(db, "viral_run", { platform });
}
