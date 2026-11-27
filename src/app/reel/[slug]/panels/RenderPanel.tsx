"use client";

import { Renders, type RenderInfo } from "../Renders";

interface Timeline { lang: string; durationSec: number; pieces: number; captions: number }
interface Props {
  hasTimeline: boolean;
  clipsReady: boolean;
  timelines: Timeline[];
  renders: RenderInfo[];
  isActive: (type: string) => boolean;
  onStart: (body: Record<string, unknown>) => void;
}

/** Step 4: align (automatic), preview, build, watch and download. */
export function RenderPanel({ hasTimeline, clipsReady, timelines, renders, isActive, onStart }: Props) {
  return (
    <div>
      {timelines.map((t) => (
        <p key={t.lang} className="hint">{t.lang.toUpperCase()} timeline: {t.durationSec.toFixed(1)}s, {t.pieces} pieces, {t.captions} captions.</p>
      ))}
      {!hasTimeline && clipsReady && <p className="hint">Lining the clips up with the original… this takes a few seconds.</p>}
      <div className="btn-row">
        <button className="btn" disabled={!clipsReady || isActive("align")} onClick={() => onStart({ type: "align" })}>{isActive("align") ? "Aligning…" : "Align again"}</button>
        <button className="btn" disabled={!hasTimeline || isActive("preview")} onClick={() => onStart({ type: "preview" })}>{isActive("preview") ? "Rendering…" : "Preview (quick)"}</button>
        <button className="btn btn-primary" disabled={!hasTimeline || isActive("build")} onClick={() => onStart({ type: "build" })}>{isActive("build") ? "Building…" : "Build final"}</button>
      </div>
      <h3 className="sub">Videos</h3>
      <Renders renders={renders} />
    </div>
  );
}
