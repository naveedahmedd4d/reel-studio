"use client";

import { useEffect, useState } from "react";
import { postJson } from "../../../../lib/client";

interface Props {
  slug: string;
  /** Open by default (used when the reel has no video, so writing is the only way forward). */
  startOpen?: boolean;
  /** Called after the script is saved so the page can move to the review step. */
  onSaved: () => void;
}

interface Loaded { text: string; example: string; characters: string[] }

/** Write or paste your own script instead of having one written. Loads the current script so you can edit it by hand. */
export function ManualScript({ slug, startOpen = false, onSaved }: Props) {
  const [open, setOpen] = useState(startOpen);
  const [data, setData] = useState<Loaded | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  async function load() {
    try {
      const res = await fetch(`/api/reels/${slug}/script`);
      const d = (await res.json()) as Loaded & { error?: string };
      if (!res.ok) throw new Error(d.error ?? "could not load the editor");
      setData(d);
      setText((t) => t || d.text);
    } catch (e) {
      setErrors([e instanceof Error ? e.message : "could not load the editor"]);
    }
  }
  const toggle = () => { const next = !open; setOpen(next); if (next && !data) void load(); };
  useEffect(() => { if (startOpen) void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    setBusy(true);
    setErrors([]);
    try {
      await postJson(`/api/reels/${slug}/script`, { text });
      onSaved();
    } catch (e) {
      setErrors((e instanceof Error ? e.message : "could not save").split("; "));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="manual">
      {!startOpen && <button className="btn" onClick={toggle} aria-expanded={open}>{open ? "Hide the script editor" : "Write the script yourself"}</button>}
      {open && (
        <div className="manual-body">
          <p className="hint">
            Start each speaker with <code>[name]</code>, then add <code>en:</code>, <code>ur:</code> and <code>roman:</code> lines (Urdu needs Roman Urdu for captions). Add a line <code>format: 16:9</code> at the top for a wide video (the default is tall 9:16). A speaker called <code>[narrator]</code> is a voice over the scene with no one on screen speaking.
            {data && data.characters.length > 0 && <> Characters you can use: <strong>{data.characters.join(", ")}</strong>.</>}
          </p>
          <label className="field">
            <span>Script</span>
            <textarea className="manual-text" value={text} onChange={(e) => setText(e.target.value)} rows={14} spellCheck={false} dir="auto" placeholder="[gendu]&#10;en: Hello!" />
          </label>
          {errors.length > 0 && (
            <ul className="error" role="alert">{errors.map((m) => <li key={m}>{m}</li>)}</ul>
          )}
          <div className="btn-row">
            <button className="btn btn-primary" onClick={save} disabled={busy || !text.trim()}>{busy ? "Saving…" : "Save script"}</button>
            {data && <button className="btn" type="button" onClick={() => setText(data.example)} disabled={busy}>Use the example</button>}
          </div>
          <small>Saving makes one clip per line. If a script already exists, this saves a new version of it.</small>
        </div>
      )}
    </div>
  );
}
