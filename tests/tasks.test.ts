import { describe, expect, it } from "vitest";
import { ACTIVE, BLOCKED, MAX_ATTEMPTS, TASK_STATUSES, TERMINAL, afterFailure, canTransition, isActive, isBlocked, isTerminal, staleStatuses } from "../src/tasks/state";
import { planTasks, taskDraft } from "../src/tasks/plan";
import type { ClipCard } from "../src/script/cards";
import { DEFAULT_CLIP_SITE } from "../src/lib/clip-site";

describe("task statuses", () => {
  it("puts every status in exactly one group, and covers the database list", () => {
    const groups = [["queued"], [...ACTIVE], [...BLOCKED], [...TERMINAL]];
    expect(groups.flat().sort()).toEqual([...TASK_STATUSES].sort());
    expect(new Set(groups.flat()).size).toBe(TASK_STATUSES.length);
  });

  it("knows which are active, blocked and finished", () => {
    expect(isActive("generating")).toBe(true);
    expect(isActive("queued")).toBe(false);
    expect(isBlocked("needs_captcha")).toBe(true);
    expect(isBlocked("out_of_credits")).toBe(true);
    expect(isTerminal("done")).toBe(true);
    expect(isTerminal("failed")).toBe(true);
    expect(isTerminal("needs_login")).toBe(false);
  });
});

describe("canTransition", () => {
  it("lets the extension walk a task forward through the usual steps", () => {
    const path = ["queued", "opening", "uploading_refs", "submitting", "generating", "downloading", "done"] as const;
    for (let i = 0; i < path.length - 1; i++) expect(canTransition(path[i]!, path[i + 1]!), `${path[i]} -> ${path[i + 1]}`).toBe(true);
  });

  it("lets a step be skipped forward (a site with no reference upload)", () => {
    expect(canTransition("opening", "submitting")).toBe(true);
  });

  it("lets any active step block on a login, captcha, human check or lack of credits", () => {
    for (const from of ACTIVE) for (const to of BLOCKED) expect(canTransition(from, to), `${from} -> ${to}`).toBe(true);
  });

  it("lets an active step repeat itself (a heartbeat) and fail or be handed back", () => {
    for (const s of ACTIVE) {
      expect(canTransition(s, s)).toBe(true);
      expect(canTransition(s, "failed")).toBe(true);
      expect(canTransition(s, "queued")).toBe(true);
    }
  });

  it("lets a blocked task be resumed or given up, never jump ahead", () => {
    for (const b of BLOCKED) {
      expect(canTransition(b, "queued")).toBe(true);
      expect(canTransition(b, "failed")).toBe(true);
      expect(canTransition(b, "done")).toBe(false);
      expect(canTransition(b, "generating")).toBe(false);
    }
  });

  it("refuses to go backwards or skip the queue", () => {
    expect(canTransition("generating", "opening")).toBe(false);
    expect(canTransition("queued", "generating")).toBe(false);
    expect(canTransition("queued", "done")).toBe(false);
    expect(canTransition("queued", "needs_login")).toBe(false);
  });

  it("lets a finished or failed task be queued again on purpose, and nothing else", () => {
    expect(canTransition("done", "queued")).toBe(true);
    expect(canTransition("failed", "queued")).toBe(true);
    expect(canTransition("done", "failed")).toBe(false);
    expect(canTransition("failed", "done")).toBe(false);
  });
});

describe("afterFailure", () => {
  it("tries again until the attempts run out, then fails for good", () => {
    expect(afterFailure(1)).toBe("queued");
    expect(afterFailure(MAX_ATTEMPTS - 1)).toBe("queued");
    expect(afterFailure(MAX_ATTEMPTS)).toBe("failed");
    expect(afterFailure(MAX_ATTEMPTS + 5)).toBe("failed");
  });
});

describe("staleStatuses", () => {
  it("are the active ones: a task stuck there means the extension went away", () => {
    expect([...staleStatuses()].sort()).toEqual([...ACTIVE].sort());
  });
});

const card = (slot: string, over: Partial<ClipCard> = {}): ClipCard => ({
  slot, saveAs: `${slot}.mp4`, character: "gendu", language: "en", line: { en: "Hi" }, motion: "waves", prompt: `Prompt for ${slot}`,
  references: [{ n: 1, label: "@image1", character: "gendu", key: "Characters/gendu.jpg", fileName: "gendu.jpg" }], status: "missing", ...over,
});

describe("taskDraft", () => {
  it("copies the slot, prompt and picture paths, and records the site settings", () => {
    const d = taskDraft(card("G1"), DEFAULT_CLIP_SITE);
    expect(d.slot).toBe("G1");
    expect(d.prompt).toBe("Prompt for G1");
    expect(d.referenceKeys).toEqual(["Characters/gendu.jpg"]);
    expect(d.settings).toMatchObject({ site: { name: DEFAULT_CLIP_SITE.name, url: DEFAULT_CLIP_SITE.url }, saveAs: "G1.mp4" });
    expect((d.settings as { options: unknown[] }).options.length).toBe(DEFAULT_CLIP_SITE.settings.length);
  });

  it("has an empty picture list for a card with none", () => {
    expect(taskDraft(card("G2", { references: [] }), DEFAULT_CLIP_SITE).referenceKeys).toEqual([]);
  });
});

describe("planTasks", () => {
  const cards = [card("G1"), card("G2"), card("G3")];

  it("creates a task for every clip when there are none", () => {
    const p = planTasks(cards, [], DEFAULT_CLIP_SITE);
    expect(p.create.map((d) => d.slot)).toEqual(["G1", "G2", "G3"]);
    expect(p.requeueSlots).toEqual([]);
  });

  it("skips clips that already have a task in flight or finished", () => {
    const p = planTasks(cards, [{ slot: "G1", status: "queued" }, { slot: "G2", status: "generating" }, { slot: "G3", status: "done" }], DEFAULT_CLIP_SITE);
    expect(p.create).toEqual([]);
    expect(p.skipped).toEqual(["G1", "G2", "G3"]);
  });

  it("does not make a second task for a blocked clip: it waits for you", () => {
    expect(planTasks([card("G1")], [{ slot: "G1", status: "needs_captcha" }], DEFAULT_CLIP_SITE).create).toEqual([]);
  });

  it("queues failed clips again instead of making duplicates", () => {
    const p = planTasks(cards, [{ slot: "G1", status: "failed" }], DEFAULT_CLIP_SITE);
    expect(p.requeueSlots).toEqual(["G1"]);
    expect(p.create.map((d) => d.slot)).toEqual(["G2", "G3"]);
  });

  it("skips a clip whose file is already uploaded", () => {
    const p = planTasks([card("G1", { status: "ready" }), card("G2")], [], DEFAULT_CLIP_SITE);
    expect(p.create.map((d) => d.slot)).toEqual(["G2"]);
    expect(p.skipped).toEqual(["G1"]);
  });

  it("can be told to redo clips that are already ready", () => {
    expect(planTasks([card("G1", { status: "ready" })], [], DEFAULT_CLIP_SITE, { includeReady: true }).create.map((d) => d.slot)).toEqual(["G1"]);
  });

  it("refuses a card with no prompt", () => {
    expect(() => planTasks([card("G1", { prompt: "  " })], [], DEFAULT_CLIP_SITE)).toThrow(/G1.*prompt/i);
  });
});
