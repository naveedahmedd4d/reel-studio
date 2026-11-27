/** How long the "Reel created" banner stays on screen after the reel is made. */
export const CREATED_NOTICE_MS = 20_000;

export interface DownloadJob { type: string; status: string; logTail: string; updatedAt?: string | null }

/**
 * Slugs of reels the user just made from the feed: finished download jobs from this page visit (not old history),
 * finished less than `ttlMs` ago, and not closed by the user. An old job is never shown again after a reload.
 */
export function recentlyCreated(
  jobs: DownloadJob[], openedAt: number, now: number, dismissed: ReadonlySet<string>, ttlMs = CREATED_NOTICE_MS,
): string[] {
  const slugs: string[] = [];
  for (const j of jobs) {
    if (j.type !== "download_video" || j.status !== "done" || !j.updatedAt) continue;
    const finished = Date.parse(j.updatedAt);
    if (Number.isNaN(finished) || finished < openedAt || now - finished > ttlMs) continue;
    const slug = /created reel '([a-z0-9-]+)'/.exec(j.logTail)?.[1];
    if (slug && !dismissed.has(slug) && !slugs.includes(slug)) slugs.push(slug);
  }
  return slugs;
}
