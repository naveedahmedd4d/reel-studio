"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { JobRow } from "../use-jobs";

interface Props {
  slug: string;
  /** Changes when the script does, so the list is read again. */
  scriptKey: string;
  running: boolean;
  lastJob: JobRow | undefined;
  onStart: (body: Record<string, unknown>) => void;
  onChanged: () => void;
}

interface NarLine { id: string; lang: "ur" | "en"; text: string; state: "missing" | "ready" | "changed" | "error"; key: string | null; durationSec: number | null; error: string | null }

const NOTE: Record<NarLine["state"], string> = { missing: "needs a voice", ready: "voice ready", changed: "words changed: make it again", error: "cannot be read" };

/** The narrator's voice: make it (Microsoft's free voices, on this Mac), then listen to each line. Shown only when the script has narrator lines. */
export function NarrationPanel({ slug, scriptKey, running, lastJob, onStart, onChanged }: Props) {
  const [lines, setLines] = useState<NarLine[]>([]);
  const [error, setError] = useState("");
  const was = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/reels/${slug}/narration`);
      const d = (await res.json()) as { lines?: NarLine[]; error?: string };
      if (!res.ok) throw new Error(d.error ?? "could not load the narration");
      setLines(d.lines ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "could not load the narration");
    }
  }, [slug]);

  useEffect(() => { void load(); }, [load, scriptKey]);
  useEffect(() => { // a job just finished: show the new voices
    if (was.current && !running) { void load(); onChanged(); }
    was.current = running;
  }, [running, load, onChanged]);

  if (lines.length === 0) return null;
  const todo = lines.filter((l) => l.state !== "ready").length;
  const failed = lastJob?.type === "narrate" && lastJob.status === "failed" ? lastJob.error : null;
  const last = (lastJob?.logTail ?? "").trim().split("\n").filter(Boolean).at(-1);
  return (
    <section className="narration" aria-labelledby="narr-h">
      <h3 id="narr-h" className="sub">Narrator voice</h3>
      <p className="hint">Make the narrator's voice before the clips are aligned. It is made on this Mac with Microsoft's free voices, so it needs internet. Listen to each line, change the words in the script if needed, and make it again.</p>
      <div className="btn-row">
        <button className="btn btn-primary" onClick={() => onStart({ type: "narrate" })} disabled={running || todo === 0}>
          {running ? "Making the voice…" : todo === 0 ? "All voices are made" : `Make the voice (${todo} line${todo === 1 ? "" : "s"})`}
        </button>
      </div>
      {running && last && <p role="status">{last}</p>}
      {(failed || error) && <p className="error" role="alert">{failed ?? error}</p>}
      <ul className="narr-list">
        {lines.map((l) => (
          <li key={l.id} className={`narr narr-${l.state}`}>
            <span className="line-slot">{l.id}</span>
            <div>
              <p className="line-text" lang={l.lang} dir={l.lang === "ur" ? "rtl" : "ltr"}>{l.text || l.error}</p>
              <small>{NOTE[l.state]}{l.durationSec ? ` · ${l.durationSec.toFixed(1)}s` : ""}</small>
              {l.key && l.state !== "missing" && <audio controls preload="none" src={`/api/files/${l.key}`} aria-label={`Narrator voice for ${l.id}`} />}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
