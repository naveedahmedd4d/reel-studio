import { describe, expect, it } from "vitest";
import { STEPS, currentStep, stepStatuses, type FlowFacts } from "../src/lib/flow";

const base: FlowFacts = { hasOriginal: true, hasBeats: false, hasScript: false, state: "new", clipsReady: 0, clipsTotal: 0 };

describe("currentStep", () => {
  it("starts at analyze until the analysis exists", () => {
    expect(currentStep(base)).toEqual({ step: "analyze" });
    expect(currentStep({ ...base, state: "analyzing" })).toEqual({ step: "analyze" });
  });
  it("moves to choosing characters once analyzed", () => {
    expect(currentStep({ ...base, hasBeats: true, state: "analyzed" })).toEqual({ step: "script", phase: "choose" });
  });
  it("shows the script for review until it is approved", () => {
    expect(currentStep({ ...base, hasBeats: true, hasScript: true, state: "scripted", clipsTotal: 3 })).toEqual({ step: "script", phase: "review" });
  });
  it("treats a re-analyze after scripting as still needing review", () => {
    expect(currentStep({ ...base, hasBeats: true, hasScript: true, state: "analyzed", clipsTotal: 3 })).toEqual({ step: "script", phase: "review" });
  });
  it("moves to clips after approval, until every clip is in", () => {
    const f = { ...base, hasBeats: true, hasScript: true, state: "waiting_clips", clipsTotal: 3, clipsReady: 2 };
    expect(currentStep(f)).toEqual({ step: "clips" });
  });
  it("moves to render when every clip is ready", () => {
    expect(currentStep({ ...base, hasBeats: true, hasScript: true, state: "aligning", clipsTotal: 3, clipsReady: 3 })).toEqual({ step: "render" });
    expect(currentStep({ ...base, hasBeats: true, hasScript: true, state: "built", clipsTotal: 3, clipsReady: 3 })).toEqual({ step: "render" });
  });
  it("does not render a script-less reel with zero clips", () => {
    expect(currentStep({ ...base, hasBeats: true, hasScript: true, state: "waiting_clips", clipsTotal: 0 })).toEqual({ step: "clips" });
  });
});

describe("imported reels (script but no analysis)", () => {
  it("skip the analyze step instead of getting stuck on it", () => {
    const f = { ...base, hasOriginal: false, hasBeats: false, hasScript: true, state: "built", clipsReady: 3, clipsTotal: 3 };
    expect(currentStep(f)).toEqual({ step: "render" });
  });
  it("still ask for review when such a reel has an unapproved script", () => {
    expect(currentStep({ ...base, hasOriginal: false, hasScript: true, state: "scripted", clipsTotal: 2 })).toEqual({ step: "script", phase: "review" });
  });
});

describe("stepStatuses", () => {
  it("marks earlier steps done, the current one current and later ones locked", () => {
    expect(STEPS.map((s) => s.id)).toEqual(["analyze", "script", "clips", "render"]);
    expect(stepStatuses("clips")).toEqual({ analyze: "done", script: "done", clips: "current", render: "locked" });
    expect(stepStatuses("analyze")).toEqual({ analyze: "current", script: "locked", clips: "locked", render: "locked" });
  });
});
