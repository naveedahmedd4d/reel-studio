import { existsSync, mkdirSync, renameSync } from "node:fs";
import path from "node:path";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import * as t from "../db/schema";
import type { Db } from "../jobs/queue";
import type { Files } from "../files";
import { HttpError, SLUG_RE, safeResolve } from "../lib/security";

export const titleSchema = z.object({ title: z.string().trim().min(1, "the title cannot be empty").max(120, "the title is too long (120 characters at most)") });

/** A reel with a job in one of these states cannot be deleted: the worker may still be writing its files. */
export const BUSY_JOB_STATUSES = ["queued", "running", "waiting_for_quota"] as const;

/** Deleted reels' folders go here (inside DATA_DIR) instead of being erased, so nothing is lost by a mis-click. */
export const TRASH_DIR = ".reel-studio-trash";

const checkSlug = (slug: string): string => {
  if (!SLUG_RE.test(slug)) throw new HttpError(400, "invalid reel name");
  return slug;
};

/** Where a reel's folder is moved to: `<DATA_DIR>/.reel-studio-trash/<slug>-<timestamp>`. */
export function trashTarget(dataDir: string, slug: string, now: Date): string {
  const stamp = now.toISOString().replace(/[:.]/g, "-");
  return path.join(dataDir, TRASH_DIR, `${checkSlug(slug)}-${stamp}`);
}

/** Move `projects/<slug>` into the trash. Returns the new location, or null when the reel has no folder. */
export function moveToTrash(dataDir: string, slug: string, now = new Date()): string | null {
  const from = safeResolve(dataDir, `projects/${checkSlug(slug)}`);
  if (!existsSync(from)) return null;
  const to = trashTarget(dataDir, slug, now);
  mkdirSync(path.dirname(to), { recursive: true });
  renameSync(from, to);
  return to;
}

export function undoTrash(from: string, dataDir: string, slug: string): void {
  renameSync(from, safeResolve(dataDir, `projects/${checkSlug(slug)}`));
}

/** Change a reel's display title. The slug (and so its folder and file keys) never changes. */
export async function renameReel(db: Db, slug: string, rawTitle: unknown): Promise<string> {
  const { title } = titleSchema.parse({ title: rawTitle });
  const rows = await db.update(t.reels).set({ title, updatedAt: sql`now()` }).where(eq(t.reels.slug, checkSlug(slug))).returning({ id: t.reels.id });
  if (!rows.length) throw new HttpError(404, "reel not found");
  return title;
}

/**
 * Delete a reel: its database rows (clips, script, timelines, jobs and files rows cascade), the folder moved to the
 * trash, and the source video put back in the Discover feed. Refuses while a job for it is still waiting or running.
 */
export async function deleteReel(db: Db, slug: string, dataDir: string, now = new Date(), files?: Files): Promise<{ trashedTo: string | null }> {
  checkSlug(slug);
  const [reel] = await db.select({ id: t.reels.id, candidateId: t.reels.candidateId }).from(t.reels).where(eq(t.reels.slug, slug));
  if (!reel) throw new HttpError(404, "reel not found");
  const busy = await db.select({ id: t.jobs.id }).from(t.jobs).where(and(eq(t.jobs.reelId, reel.id), inArray(t.jobs.status, [...BUSY_JOB_STATUSES])));
  if (busy.length) throw new HttpError(409, "a job for this reel is still waiting or running. Let it finish first.");

  // With files in an object store there is no folder to move: the files are erased once the database rows are gone.
  const inStore = files?.mode === "store";
  const trashed = inStore ? null : moveToTrash(dataDir, slug, now);
  try {
    await db.transaction(async (tx) => {
      if (reel.candidateId != null) {
        await tx.update(t.candidates).set({ status: "new" }).where(and(eq(t.candidates.id, reel.candidateId), eq(t.candidates.status, "selected")));
      }
      await tx.delete(t.reels).where(eq(t.reels.id, reel.id));
    });
  } catch (e) {
    if (trashed) undoTrash(trashed, dataDir, slug); // keep the folder and the row together
    throw e;
  }
  if (inStore) await files!.removePrefix(`projects/${slug}/`);
  return { trashedTo: trashed ? path.relative(dataDir, trashed) : null };
}
