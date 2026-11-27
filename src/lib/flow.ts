export const STEPS = [
  { id: "analyze", title: "Analyze", hint: "Read the video's timing and language" },
  { id: "script", title: "Script", hint: "Pick characters, write and approve the script" },
  { id: "clips", title: "Clips", hint: "Make the clips, then upload them" },
  { id: "render", title: "Render", hint: "Align, preview and build the final video" },
] as const;

export type StepId = (typeof STEPS)[number]["id"];

export interface FlowFacts {
  hasOriginal: boolean;
  hasBeats: boolean;
  hasScript: boolean;
  state: string;
  clipsReady: number;
  clipsTotal: number;
}

const APPROVED = new Set(["waiting_clips", "aligning", "built"]);

/**
 * Where this reel is in the flow. The script is "approved" once you press Approve, which moves the reel
 * to waiting_clips. Writing the script again puts it back to `scripted`, so it needs approving again.
 */
export function currentStep(f: FlowFacts): { step: StepId; phase?: "choose" | "review" } {
  // Reels imported from older projects have a script but were never analyzed: skip that step for them.
  if (!f.hasBeats && !f.hasScript) return { step: "analyze" };
  if (!f.hasScript) return { step: "script", phase: "choose" };
  if (!APPROVED.has(f.state)) return { step: "script", phase: "review" };
  return f.clipsTotal > 0 && f.clipsReady >= f.clipsTotal ? { step: "render" } : { step: "clips" };
}

export function stepStatuses(current: StepId): Record<StepId, "done" | "current" | "locked"> {
  const at = STEPS.findIndex((s) => s.id === current);
  return Object.fromEntries(STEPS.map((s, i) => [s.id, i < at ? "done" : i === at ? "current" : "locked"])) as Record<StepId, "done" | "current" | "locked">;
}
