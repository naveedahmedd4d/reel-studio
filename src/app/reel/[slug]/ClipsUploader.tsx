"use client";

import { useRef, useState } from "react";
import { postJson, uploadFile } from "../../../lib/client";

const WARN: Record<string, string> = {
  wrong_shape: "Not 9:16", no_audio: "No audio", no_speech: "No speech heard", too_short: "Under 1 second", unreadable: "Not readable",
};

export interface ClipInfo { slot: string; status: string; warnings: string[] }

/** Pick or drop the clips you made. They upload one by one, then the clip check runs. */
export function ClipsUploader({ slug, clips, disabled, onQueued }: { slug: string; clips: ClipInfo[]; disabled: boolean; onQueued: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [state, setState] = useState<{ name: string; fraction: number }[]>([]);
  const [error, setError] = useState("");
  const uploading = state.some((s) => s.fraction < 1);

  async function send(list: FileList | File[]) {
    const files = [...list].filter((f) => f.type.startsWith("video/") || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name));
    if (!files.length) return setError("Those do not look like video files.");
    setError("");
    setState(files.map((f) => ({ name: f.name, fraction: 0 })));
    try {
      for (const [i, f] of files.entries()) {
        await uploadFile(`/api/reels/${slug}/clips?name=${encodeURIComponent(f.name)}`, f, (fr) =>
          setState((s) => s.map((x, k) => (k === i ? { ...x, fraction: fr } : x))));
      }
      await postJson(`/api/reels/${slug}/jobs`, { type: "ingest_clips" });
      onQueued();
    } catch (e) {
      setError(e instanceof Error ? e.message : "upload failed");
    } finally {
      setState([]);
    }
  }

  return (
    <div>
      <div
        className={`drop ${over ? "drop-over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) void send(e.dataTransfer.files); }}
      >
        <p>Drop your clips here, named <code>G1.mp4</code>, <code>G2.mp4</code>… (names like <code>scene02.mp4</code> work too)</p>
        <button type="button" className="btn" disabled={disabled || uploading} onClick={() => input.current?.click()}>Choose clips</button>
        <input ref={input} type="file" accept="video/*" multiple hidden onChange={(e) => e.target.files && void send(e.target.files)} />
      </div>
      {state.map((s) => (
        <p key={s.name} className="up-row">{s.name}<span className="progress progress-sm"><span style={{ transform: `scaleX(${s.fraction})` }} /></span></p>
      ))}
      {error && <p className="error" role="alert">{error}</p>}
      {clips.length > 0 && (
        <ul className="slots">
          {clips.map((c) => (
            <li key={c.slot} className={`slot slot-${c.status}`}>
              <strong>{c.slot}</strong>
              <span>{c.status === "ready" ? "ready" : "missing"}</span>
              {c.warnings.map((w) => <em key={w}>{WARN[w] ?? w}</em>)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
