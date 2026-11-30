import type { ClipSite } from "../lib/clip-site";
import type { ClipCard } from "../script/cards";

export interface TaskDraft {
  slot: string;
  prompt: string;
  /** Picture paths relative to DATA_DIR, in the order they are attached (@image1 first). */
  referenceKeys: string[];
  settings: Record<string, unknown>;
}

/** What the extension needs to know to make this clip: the text, the pictures, the site and how to set it up. */
export function taskDraft(card: ClipCard, site: ClipSite): TaskDraft {
  return {
    slot: card.slot,
    prompt: card.prompt,
    referenceKeys: card.references.map((r) => r.key),
    settings: { site: { name: site.name, url: site.url }, saveAs: card.saveAs, options: site.settings, instructions: site.instructions },
  };
}

export interface TaskPlan {
  create: TaskDraft[];
  /** Failed (or, when asked, finished) slots to put back in the queue instead of making a second task. */
  requeueSlots: string[];
  skipped: string[];
}

/**
 * Decide what to do for each clip so that pressing "Send to the extension" twice never makes duplicates:
 * clips with a task in flight, blocked or done are left alone, failed ones are queued again, new ones get a task,
 * and clips whose file is already uploaded are skipped unless `includeReady` asks to redo them.
 */
export function planTasks(
  cards: readonly ClipCard[],
  existing: readonly { slot: string; status: string }[],
  site: ClipSite,
  opts: { includeReady?: boolean } = {},
): TaskPlan {
  const plan: TaskPlan = { create: [], requeueSlots: [], skipped: [] };
  for (const card of cards) {
    if (!card.prompt.trim()) throw new Error(`clip ${card.slot} has no prompt`);
    const mine = existing.filter((t) => t.slot === card.slot).map((t) => t.status);
    if (mine.some((s) => s !== "failed" && s !== "done")) plan.skipped.push(card.slot); // queued, active or blocked
    else if (mine.includes("done")) (opts.includeReady ? plan.requeueSlots : plan.skipped).push(card.slot);
    else if (mine.includes("failed")) plan.requeueSlots.push(card.slot);
    else if (card.status === "ready" && !opts.includeReady) plan.skipped.push(card.slot);
    else plan.create.push(taskDraft(card, site));
  }
  return plan;
}
