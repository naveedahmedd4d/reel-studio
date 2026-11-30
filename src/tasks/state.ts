/** A task is one clip (or image) the Chrome extension must make on a site. These are its stages. */
export const ACTIVE = ["opening", "uploading_refs", "submitting", "generating", "downloading"] as const;
/** The site needs a person: sign in, solve a check, look at something odd, or add credits. The extension waits, it never works around these. */
export const BLOCKED = ["needs_login", "needs_captcha", "needs_human", "out_of_credits"] as const;
export const TERMINAL = ["done", "failed"] as const;
export const TASK_STATUSES = ["queued", ...ACTIVE, ...BLOCKED, ...TERMINAL] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];
export type ActiveStatus = (typeof ACTIVE)[number];
export type BlockedStatus = (typeof BLOCKED)[number];

/** A task that fails is tried again until it has been tried this many times. */
export const MAX_ATTEMPTS = 3;

export const isActive = (s: string): s is ActiveStatus => (ACTIVE as readonly string[]).includes(s);
export const isBlocked = (s: string): s is BlockedStatus => (BLOCKED as readonly string[]).includes(s);
export const isTerminal = (s: string): boolean => (TERMINAL as readonly string[]).includes(s);

/**
 * Which status changes are allowed. Forward through the stages (steps may be skipped), from any active stage into a blocked
 * one, back to the queue, or to failed. A blocked task is resumed (queued) or given up (failed). Finished tasks can be
 * queued again on purpose. `done` can only follow `downloading`, so a clip is never marked done without being fetched.
 */
export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  if (from === "queued") return to === "opening";
  if (isActive(from)) {
    if (isActive(to)) return ACTIVE.indexOf(to) >= ACTIVE.indexOf(from);
    if (to === "done") return from === "downloading";
    return isBlocked(to) || to === "failed" || to === "queued";
  }
  if (isBlocked(from)) return to === "queued" || to === "failed";
  return to === "queued"; // done or failed, redone on purpose
}

/** What a failure leads to: another try, or giving up once the attempts are used. */
export const afterFailure = (attempts: number): "queued" | "failed" => (attempts >= MAX_ATTEMPTS ? "failed" : "queued");

/** A task sitting in one of these for too long means the extension went away, so it goes back to the queue. */
export const staleStatuses = (): readonly ActiveStatus[] => ACTIVE;
