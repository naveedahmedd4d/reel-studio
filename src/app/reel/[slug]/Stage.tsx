"use client";

import type { ReactNode } from "react";
import type { StepId } from "../../../lib/flow";

interface Props {
  id: StepId;
  number: number;
  title: string;
  hint: string;
  status: "done" | "current" | "locked";
  open: boolean;
  onToggle: () => void;
  summary?: ReactNode;
  children: ReactNode;
}

/** One step of the flow. The current step is open, finished steps fold up to a summary, later steps wait. */
export function Stage({ id, number, title, hint, status, open, onToggle, summary, children }: Props) {
  return (
    <section className={`stage stage-${status}`} aria-labelledby={`stage-${id}`}>
      <header className="stage-head">
        <span className="stage-no" aria-hidden="true">{status === "done" ? "✓" : number}</span>
        <div className="stage-title">
          <h2 id={`stage-${id}`}>{title}</h2>
          <p>{status === "locked" ? "Waiting for the earlier steps." : open ? hint : summary ?? hint}</p>
        </div>
        {status !== "locked" && status !== "current" && (
          <button type="button" className="btn btn-sm" aria-expanded={open} onClick={onToggle}>{open ? "Hide" : "View"}</button>
        )}
      </header>
      {status !== "locked" && open && <div className="stage-body">{children}</div>}
    </section>
  );
}
