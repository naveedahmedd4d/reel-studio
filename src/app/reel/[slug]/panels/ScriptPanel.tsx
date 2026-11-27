"use client";

import { useState } from "react";
import type { Beats, Script } from "../../../../schemas";
import type { JobRow } from "../use-jobs";

export interface CharacterOption { name: string; image: string | null }

interface Props {
  characters: CharacterOption[];
  script: Script | null;
  beats: Beats | null;
  phase: "choose" | "review" | "approved";
  running: boolean;
  lastJob: JobRow | undefined;
  onWrite: (characters: string[]) => void;
  onApprove: () => void;
}

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

function Chooser({ characters, onWrite, running, label }: { characters: CharacterOption[]; onWrite: (c: string[]) => void; running: boolean; label: string }) {
  const [chosen, setChosen] = useState<string[]>(characters.slice(0, 2).map((c) => c.name));
  const toggle = (n: string) => setChosen((s) => (s.includes(n) ? s.filter((x) => x !== n) : [...s, n]));
  return (
    <fieldset className="cast">
      <legend>Who is in your reel?</legend>
      <ul className="cast-list">
        {characters.map((c) => (
          <li key={c.name}>
            <label className={`cast-card ${chosen.includes(c.name) ? "cast-on" : ""}`}>
              <input type="checkbox" checked={chosen.includes(c.name)} onChange={() => toggle(c.name)} />
              {c.image ? <img src={`/api/files/${c.image}`} alt="" loading="lazy" /> : <span className="cast-none" aria-hidden="true" />}
              <span>{c.name}</span>
            </label>
          </li>
        ))}
      </ul>
      <button className="btn btn-primary" disabled={chosen.length === 0 || running} onClick={() => onWrite(chosen)}>
        {running ? "Writing…" : label}
      </button>
      {chosen.length === 0 && <small>Pick at least one character.</small>}
    </fieldset>
  );
}

/** Step 2: choose the cast, write the script, read it, then approve it to move on. */
export function ScriptPanel({ characters, script, beats, phase, running, lastJob, onWrite, onApprove }: Props) {
  const [again, setAgain] = useState(false);

  if (running) {
    const lines = (lastJob?.logTail ?? "").trim().split("\n").filter(Boolean);
    return (
      <div className="working" role="status">
        <div className="progress"><span style={{ transform: `scaleX(${lastJob?.progress ?? 0.2})` }} /></div>
        <p>{lines.at(-1) ?? "Writing the script…"}</p>
        <small>It writes original lines that fit each speaking moment. About a minute.</small>
      </div>
    );
  }
  if (phase === "choose" || !script) {
    return (
      <div>
        {lastJob?.status === "failed" && lastJob.type === "write_script" && <p className="error">{lastJob.error}</p>}
        <Chooser characters={characters} onWrite={onWrite} running={running} label="Create script" />
      </div>
    );
  }

  const budget = new Map((beats?.beats ?? []).map((b) => [b.id, b.wordBudget ?? 0]));
  return (
    <div>
      <ol className="script-lines">
        {script.lines.map((l) => {
          const clip = script.clips.find((c) => c.lineIds.includes(l.id));
          const n = words(l.text.roman ?? l.text.en ?? l.text.ur ?? "");
          const room = l.beatId ? budget.get(l.beatId) : undefined;
          return (
            <li key={l.id} className="sline">
              <span className="line-slot">{clip?.slot ?? "–"}</span>
              <div>
                <p className="line-who">{l.character}</p>
                {l.text.ur && <p className="line-ur" lang="ur" dir="rtl">{l.text.ur}</p>}
                <p className="line-text">{l.text.roman ?? l.text.en}</p>
                {l.text.en && l.text.roman && <p className="line-en">{l.text.en}</p>}
                {l.motion && <p className="line-motion">{l.motion}</p>}
              </div>
              <span className={`fit ${room && n > room + 2 ? "fit-long" : ""}`}>{n} words{room ? ` / room for ${room}` : ""}</span>
            </li>
          );
        })}
      </ol>
      {phase === "review" && (
        <div className="decide">
          <p>Read it through. If it is right, approve it and we move on to making the clips.</p>
          <div className="btn-row">
            <button className="btn btn-primary" onClick={onApprove}>Approve script and continue</button>
            <button className="btn" onClick={() => setAgain((v) => !v)} aria-expanded={again}>Write it again</button>
          </div>
        </div>
      )}
      {(again || phase === "approved") && (
        <div className="decide">
          {phase === "approved" && <p className="hint">Writing it again means you will need to approve it and make the clips again.</p>}
          <Chooser characters={characters} onWrite={(c) => { setAgain(false); onWrite(c); }} running={running} label="Write it again" />
        </div>
      )}
    </div>
  );
}
