"use client";

import { useEffect, useRef, useState } from "react";
import { autoAssign, explainUnassigned, reassign, uploadName, type Assignment } from "../../../clips/assign";
import { postJson, uploadFile } from "../../../lib/client";
import type { VideoFormat } from "../../../schemas";

const WARN: Record<string, string> = {
  wrong_shape: "Not 9:16", no_audio: "No audio", no_speech: "No speech heard", too_short: "Under 1 second", unreadable: "Not readable",
};
const isVideo = (f: File): boolean => f.type.startsWith("video/") || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name);
const mb = (n: number): string => `${(n / 1e6).toFixed(1)} MB`;

export interface ClipInfo { slot: string; status: string; warnings: string[] }

/**
 * Pick or drop the clips you made, whatever they are called. Each one is matched to a scene (by its name when it says which,
 * otherwise in the order the clips were made), you check the previews and fix any match, then they upload under the right names.
 */
export function ClipsUploader({ slug, clips, labels = {}, format, disabled, onQueued }: { slug: string; clips: ClipInfo[]; labels?: Record<string, string>; format?: VideoFormat; disabled: boolean; onQueued: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [urls, setUrls] = useState<string[]>([]);
  const [plan, setPlan] = useState<Assignment[]>([]);
  const [progress, setProgress] = useState<Record<number, number>>({});
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const slots = clips.map((c) => c.slot);
  const ready = clips.filter((c) => c.status === "ready").map((c) => c.slot);
  const urlsRef = useRef<string[]>([]);
  useEffect(() => () => urlsRef.current.forEach((u) => URL.revokeObjectURL(u)), []);

  function reset() {
    urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    urlsRef.current = [];
    setFiles([]); setUrls([]); setPlan([]); setProgress({});
  }

  function pick(list: FileList | File[]) {
    const chosen = [...list].filter(isVideo);
    if (!chosen.length) return setError("Those do not look like video files.");
    setError("");
    reset();
    const made = chosen.map((f) => URL.createObjectURL(f));
    urlsRef.current = made;
    setFiles(chosen); setUrls(made);
    setPlan(autoAssign(chosen.map((f) => ({ name: f.name, lastModified: f.lastModified })), slots, ready));
  }

  async function send() {
    const jobs = plan.flatMap((a, i) => (a.slot ? [{ i, name: uploadName(a.slot, a.file.name) }] : []));
    if (!jobs.length) return;
    setUploading(true); setError("");
    try {
      for (const { i, name } of jobs) {
        await uploadFile(`/api/reels/${slug}/clips?name=${encodeURIComponent(name)}`, files[i]!, (fr) => setProgress((p) => ({ ...p, [i]: fr })));
      }
      await postJson(`/api/reels/${slug}/jobs`, { type: "ingest_clips" });
      reset();
      onQueued();
    } catch (e) {
      setError(e instanceof Error ? e.message : "upload failed");
    } finally {
      setUploading(false);
    }
  }

  const used = new Set(plan.map((a) => a.slot).filter(Boolean) as string[]);
  const missing = slots.filter((s) => !ready.includes(s) && !used.has(s));
  const replacing = [...used].filter((s) => ready.includes(s));
  const count = used.size;
  const leftOut = explainUnassigned(plan, slots, ready);

  return (
    <div>
      <div
        className={`drop ${over ? "drop-over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled && !uploading) pick(e.dataTransfer.files); }}
      >
        <p>Drop the clips you made here, with any names. You will check which scene each one is before anything uploads.</p>
        <button type="button" className="btn" disabled={disabled || uploading} onClick={() => input.current?.click()}>Choose clips</button>
        <input ref={input} type="file" accept="video/*" multiple hidden onChange={(e) => { if (e.target.files) pick(e.target.files); e.target.value = ""; }} />
      </div>

      {plan.length > 0 && (
        <div className="assign">
          <p className="hint">Clips whose name says the scene (G3, scene03) keep it. The others are matched in the order they were made: check each preview and change any that are wrong.</p>
          <table className="slots-table">
            <caption className="sr">Which scene each clip is for</caption>
            <thead><tr><th scope="col">Clip</th><th scope="col">File</th><th scope="col">Scene</th></tr></thead>
            <tbody>
              {plan.map((a, i) => (
                <tr key={`${a.file.name}-${i}`}>
                  <td><video src={urls[i]} muted playsInline preload="metadata" controls className={`assign-video ${format === "16:9" ? "assign-video-wide" : ""}`} aria-label={`Preview of ${a.file.name}`} /></td>
                  <td>{a.file.name}<br /><small>{mb(files[i]?.size ?? 0)}</small>{progress[i] !== undefined && <span className="progress progress-sm"><span style={{ transform: `scaleX(${progress[i]})` }} /></span>}</td>
                  <td>
                    <select aria-label={`Scene for ${a.file.name}`} value={a.slot ?? ""} disabled={uploading} onChange={(e) => setPlan((p) => reassign(p, i, e.target.value || null))}>
                      <option value="">Skip this file</option>
                      {slots.map((s) => <option key={s} value={s}>{labels[s] ?? s}{ready.includes(s) ? " (replaces the clip there)" : ""}</option>)}
                    </select>
                    {a.slot && <small className="assign-why">{a.why === "name" ? "from its name" : a.why === "order" ? "by the order made" : "set by you"}</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {leftOut && <p className="notice" role="status">{leftOut}</p>}
          {missing.length > 0 && <p className="notice">Still no clip for {missing.join(", ")}. You can upload those later.</p>}
          {replacing.length > 0 && <p className="notice">This replaces the clip already there for {replacing.join(", ")}.</p>}
          <div className="btn-row">
            <button className="btn btn-primary" onClick={() => void send()} disabled={uploading || count === 0}>{uploading ? "Uploading…" : `Upload ${count} clip${count === 1 ? "" : "s"}`}</button>
            <button className="btn" onClick={reset} disabled={uploading}>Cancel</button>
          </div>
        </div>
      )}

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
