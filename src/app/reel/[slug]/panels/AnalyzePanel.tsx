"use client";

import type { Beats } from "../../../../schemas";
import type { JobRow } from "../use-jobs";

interface Props {
  hasOriginal: boolean;
  beats: Beats | null;
  transcript: string | null;
  running: boolean;
  lastJob: JobRow | undefined;
  onAnalyze: () => void;
}

const LANG: Record<string, string> = { ur: "Urdu", en: "English", mixed: "Urdu and English" };

/** Step 1: the video is read automatically. When it is done you see what was found, before anything is written. */
export function AnalyzePanel({ hasOriginal, beats, transcript, running, lastJob, onAnalyze }: Props) {
  if (!hasOriginal && !beats) return <p className="empty">No video was added to this reel. Create a new reel and upload one, or pick one in Discover.</p>;
  if (running || !beats) {
    const lines = (lastJob?.logTail ?? "").trim().split("\n").filter(Boolean);
    return (
      <div className="working" role="status">
        <div className="progress"><span style={{ transform: `scaleX(${lastJob?.progress ?? 0.15})` }} /></div>
        <p>{lines.at(-1) ?? "Starting…"}</p>
        {lastJob?.status === "failed" && <p className="error">{lastJob.error}</p>}
        {!running && !beats && <button className="btn" onClick={onAnalyze}>Analyze</button>}
        <small>This reads when people speak and in which language. It can take a minute the first time.</small>
      </div>
    );
  }
  const speech = beats.beats.filter((b) => b.kind === "speech");
  return (
    <div className="found">
      <ul className="facts">
        <li><strong>{beats.durationSec.toFixed(1)}s</strong><span>video length</span></li>
        <li><strong>{LANG[beats.language] ?? beats.language}</strong><span>language</span></li>
        <li><strong>{speech.length}</strong><span>speaking moments</span></li>
      </ul>
      <table className="slots-table">
        <caption className="sr">Speaking moments found in the video</caption>
        <thead><tr><th scope="col">#</th><th scope="col">From</th><th scope="col">To</th><th scope="col">Length</th><th scope="col">Room for about</th></tr></thead>
        <tbody>
          {speech.map((b, i) => (
            <tr key={b.id}><td>{i + 1}</td><td>{b.start.toFixed(1)}s</td><td>{b.end.toFixed(1)}s</td><td>{(b.end - b.start).toFixed(1)}s</td><td>{b.wordBudget} words</td></tr>
          ))}
        </tbody>
      </table>
      {transcript && (
        <details>
          <summary>What was said (to check the reading is right)</summary>
          <pre className="log log-light" dir="auto">{transcript}</pre>
          <small>This is only used to measure timing and to avoid copying: your script never sees these words.</small>
        </details>
      )}
      <p className="hint">Each speaking moment becomes one line and one clip. Short moments get short lines.</p>
      <button className="btn btn-sm" onClick={onAnalyze}>Analyze again</button>
    </div>
  );
}
