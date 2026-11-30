"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { JobRow } from "../use-jobs";
import type { CharacterOption } from "./ScriptPanel";

interface Props {
  slug: string;
  characters: CharacterOption[];
  extracting: boolean;
  writing: boolean;
  lastExtract: JobRow | undefined;
  lastWrite: JobRow | undefined;
  /** Queue a job on this reel. */
  onStart: (body: Record<string, unknown>) => void;
  /** Called after a job finished, so the page can refresh. */
  onChanged: () => void;
}

interface Loaded { title: string | null; outline: string | null; hasText: boolean }

const LEVELS = [
  { id: "light", label: "Light: same events, new names and words" },
  { id: "medium", label: "Medium: same message, new setting and events" },
  { id: "heavy", label: "Heavy: only the message, a different story" },
] as const;

const lastLine = (j: JobRow | undefined): string => (j?.logTail ?? "").trim().split("\n").filter(Boolean).at(-1) ?? "Starting…";

/** From the story text to a story outline, then to an original script for your characters. */
export function StoryPanel({ slug, characters, extracting, writing, lastExtract, lastWrite, onStart, onChanged }: Props) {
  const [data, setData] = useState<Loaded | null>(null);
  const [chosen, setChosen] = useState<string[]>(characters.slice(0, 2).map((c) => c.name));
  const [level, setLevel] = useState<(typeof LEVELS)[number]["id"]>("medium");
  const [lines, setLines] = useState(10);
  const [shape, setShape] = useState<"9:16" | "16:9">("9:16");
  const [narrator, setNarrator] = useState(false);
  const [error, setError] = useState("");
  const was = useRef({ extracting: false, writing: false });

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/reels/${slug}/story`);
      const d = (await res.json()) as Loaded & { error?: string };
      if (!res.ok) throw new Error(d.error ?? "could not load the story");
      setData(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : "could not load the story");
    }
  }, [slug]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { // a job just finished: show the result and refresh the page
    if ((was.current.extracting && !extracting) || (was.current.writing && !writing)) { void load(); onChanged(); }
    was.current = { extracting, writing };
  }, [extracting, writing, load, onChanged]);

  const toggle = (n: string) => setChosen((s) => (s.includes(n) ? s.filter((x) => x !== n) : [...s, n]));
  const busy = extracting || writing;
  const failed = [lastExtract, lastWrite].find((j) => j?.status === "failed" && j.error)?.error;
  const lineCount = Number.isFinite(lines) ? Math.min(40, Math.max(4, Math.round(lines))) : 10;

  return (
    <details className="transcript" open={!!data?.hasText}>
      <summary>Write from the story{data?.outline ? ` · outline: ${data.title}` : data?.hasText ? " · ready to outline" : " (needs story text first)"}</summary>
      <div className="transcript-body">
        <p className="hint">Step 1 keeps only what happens and how it feels (no sentences). Step 2 writes new dialogue for your characters from that outline, then checks it against the original text.</p>
        <div className="btn-row">
          <button className="btn" onClick={() => onStart({ type: "extract_story" })} disabled={busy || !data?.hasText}>
            {extracting ? "Reading the story…" : data?.outline ? "Make the outline again" : "1. Make the story outline"}
          </button>
        </div>
        {extracting && <p role="status">{lastLine(lastExtract)}</p>}
        {data?.outline && <pre className="log log-light" dir="auto">{data.outline}</pre>}

        {data?.outline && (
          <fieldset className="cast">
            <legend>2. Write the script</legend>
            <ul className="checks">
              {characters.map((c) => (
                <li key={c.name}><label className="check"><input type="checkbox" checked={chosen.includes(c.name)} onChange={() => toggle(c.name)} disabled={busy} /><span>{c.name}</span></label></li>
              ))}
            </ul>
            <label className="field">
              <span>How far to change the story</span>
              <select value={level} onChange={(e) => setLevel(e.target.value as typeof level)} disabled={busy}>
                {LEVELS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
              </select>
            </label>
            <label className="check">
              <input type="checkbox" checked={narrator} onChange={(e) => setNarrator(e.target.checked)} disabled={busy} />
              <span>Add a narrator (a voice that tells the story over the scenes)</span>
            </label>
            <label className="field">
              <span>Video shape</span>
              <select value={shape} onChange={(e) => setShape(e.target.value as typeof shape)} disabled={busy}>
                <option value="9:16">Tall 9:16 (reels, shorts)</option>
                <option value="16:9">Wide 16:9 (YouTube, long stories)</option>
              </select>
            </label>
            <label className="field">
              <span>About how many lines</span>
              <input type="number" min={4} max={40} value={lines} onChange={(e) => setLines(Number(e.target.value))} disabled={busy} />
            </label>
            <button className="btn btn-primary" disabled={busy || chosen.length === 0}
              onClick={() => onStart({ type: "write_story", characters: chosen, changeLevel: level, lineCount, format: shape, ...(narrator ? { narrator: true } : {}) })}>
              {writing ? "Writing…" : "Write the script from this story"}
            </button>
            {chosen.length === 0 && <small>Pick at least one character.</small>}
            {writing && <p role="status">{lastLine(lastWrite)}</p>}
          </fieldset>
        )}
        {(failed || error) && <p className="error" role="alert">{failed ?? error}</p>}
        <small>This saves a new script version. Read it in step 2 of the reel, then approve it.</small>
      </div>
    </details>
  );
}
