"use client";

import { useEffect, useRef, useState } from "react";
import { autoAssign, explainUnassigned, imageUploadName, isImageFile, reassign, type Assignment } from "../../../../clips/assign";
import { sendJson, uploadFile } from "../../../../lib/client";
import type { SceneCard } from "../../../../scenes/cards";
import { CopyButton } from "../ClipCards";

const mb = (n: number): string => `${(n / 1e6).toFixed(1)} MB`;

interface Props {
  slug: string;
  scenes: SceneCard[];
  onChanged: () => void;
}

/**
 * Optional step before the clips: a still picture for each scene, made by hand with an image tool. The clip for that scene then starts
 * from its picture, which keeps the look of the whole video the same. Pictures can be dropped in any order, with any file names.
 */
export function SceneImages({ slug, scenes, onChanged }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [urls, setUrls] = useState<string[]>([]);
  const [plan, setPlan] = useState<Assignment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const urlsRef = useRef<string[]>([]);
  useEffect(() => () => urlsRef.current.forEach((u) => URL.revokeObjectURL(u)), []);
  if (scenes.length === 0) return null;

  const slots = scenes.map((s) => s.slot);
  const ready = scenes.filter((s) => s.image).map((s) => s.slot);
  const labels = Object.fromEntries(scenes.map((s) => [s.slot, `${s.slot} · ${s.character}`]));
  const done = ready.length;

  function reset() {
    urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    urlsRef.current = [];
    setFiles([]); setUrls([]); setPlan([]);
  }
  function pick(list: FileList | File[]) {
    const chosen = [...list].filter((f) => isImageFile(f.name));
    if (!chosen.length) return setError("Those do not look like png, jpg or webp pictures.");
    setError("");
    reset();
    const made = chosen.map((f) => URL.createObjectURL(f));
    urlsRef.current = made;
    setFiles(chosen); setUrls(made);
    setPlan(autoAssign(chosen.map((f) => ({ name: f.name, lastModified: f.lastModified })), slots, ready));
  }
  async function putOne(slot: string, file: File) {
    await uploadFile(`/api/reels/${slug}/scenes?name=${encodeURIComponent(imageUploadName(slot, file.name))}`, file, () => {});
  }
  async function send() {
    setBusy(true); setError("");
    try {
      for (const [i, a] of plan.entries()) if (a.slot) await putOne(a.slot, files[i]!);
      reset();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "upload failed");
    } finally { setBusy(false); }
  }
  async function replace(slot: string, file: File | undefined) {
    if (!file) return;
    if (!isImageFile(file.name)) return setError("That does not look like a png, jpg or webp picture.");
    setBusy(true); setError("");
    try { await putOne(slot, file); onChanged(); } catch (e) { setError(e instanceof Error ? e.message : "upload failed"); } finally { setBusy(false); }
  }
  async function remove(slot: string) {
    setBusy(true); setError("");
    try { await sendJson("DELETE", `/api/reels/${slug}/scenes?slot=${slot}`); onChanged(); } catch (e) { setError(e instanceof Error ? e.message : "could not remove it"); } finally { setBusy(false); }
  }

  const used = new Set(plan.map((a) => a.slot).filter(Boolean) as string[]);
  const leftOut = explainUnassigned(plan, slots, ready);
  const count = used.size;
  const allPrompts = scenes.map((s) => `${s.slot} (save as ${s.slot}.png)\nPictures to attach: ${s.photos.map((p) => p.fileName).join(", ") || "none"}\n${s.prompt}`).join("\n\n");

  return (
    <section className="scenes" aria-labelledby="scenes-h">
      <h3 id="scenes-h" className="sub">Scene pictures <small>(optional · {done} of {scenes.length} made)</small></h3>
      <p className="hint">
        Make a still picture of each scene first, with an image tool (for example the image models on your video site). Attach the character photos shown,
        paste the prompt, and save the picture. The clip for that scene then starts from its picture, so every scene keeps the same look.
        Skip this step to make clips from the character photos alone.
      </p>
      <div className="btn-row"><CopyButton text={allPrompts} label="Copy all picture prompts" /></div>

      <div className={`drop ${over ? "drop-over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) pick(e.dataTransfer.files); }}>
        <p>Drop the pictures you made here, with any names. You check which scene each one is before anything uploads.</p>
        <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>Choose pictures</button>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => { if (e.target.files) pick(e.target.files); e.target.value = ""; }} />
      </div>

      {plan.length > 0 && (
        <div className="assign">
          <table className="slots-table">
            <caption className="sr">Which scene each picture is for</caption>
            <thead><tr><th scope="col">Picture</th><th scope="col">File</th><th scope="col">Scene</th></tr></thead>
            <tbody>
              {plan.map((a, i) => (
                <tr key={`${a.file.name}-${i}`}>
                  <td><img className="scene-thumb" src={urls[i]} alt={`Preview of ${a.file.name}`} /></td>
                  <td>{a.file.name}<br /><small>{mb(files[i]?.size ?? 0)}</small></td>
                  <td>
                    <select aria-label={`Scene for ${a.file.name}`} value={a.slot ?? ""} disabled={busy} onChange={(e) => setPlan((p) => reassign(p, i, e.target.value || null))}>
                      <option value="">Skip this file</option>
                      {slots.map((s) => <option key={s} value={s}>{labels[s]}{ready.includes(s) ? " (replaces the picture there)" : ""}</option>)}
                    </select>
                    {a.slot && <small className="assign-why">{a.why === "name" ? "from its name" : a.why === "order" ? "by the order made" : "set by you"}</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {leftOut && <p className="notice" role="status">{leftOut}</p>}
          <div className="btn-row">
            <button className="btn btn-primary" onClick={() => void send()} disabled={busy || count === 0}>{busy ? "Uploading…" : `Upload ${count} picture${count === 1 ? "" : "s"}`}</button>
            <button className="btn" onClick={reset} disabled={busy}>Cancel</button>
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      <ol className="scenelist">
        {scenes.map((s) => (
          <li key={s.slot} className="scenecard">
            <div className="clip-slot">{s.slot}</div>
            <div className="clip-main">
              <p className="line-who">{s.character === "narrator" ? "narrator · scenery only" : s.character}</p>
              <pre className="prompt" id={`scene-${s.slot}`} aria-label={`Picture prompt for ${s.slot}`}>{s.prompt}</pre>
              <div className="btn-row">
                <CopyButton text={s.prompt} label="Copy picture prompt" className="btn btn-primary btn-sm" selectId={`scene-${s.slot}`} />
                <label className="btn btn-sm">
                  {s.image ? "Replace picture" : "Choose picture"}
                  <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={busy} onChange={(e) => { void replace(s.slot, e.target.files?.[0]); e.target.value = ""; }} />
                </label>
                {s.image && <button className="btn btn-sm" disabled={busy} onClick={() => void remove(s.slot)}>Remove</button>}
                <span className={`chip chip-${s.image ? "ready" : "missing"}`}>{s.image ? "picture ready" : "no picture yet"}</span>
              </div>
            </div>
            <ul className="refs" aria-label={`Pictures for ${s.slot}`}>
              {s.image && <li className="ref"><img src={`/api/files/${s.image}`} alt={`Scene picture ${s.slot}`} loading="lazy" /><span><strong>Scene</strong> {s.image.split("/").pop()}</span></li>}
              {s.photos.map((p) => (
                <li key={p.key} className="ref">
                  <a href={`/api/files/${p.key}`} download={p.fileName} title={`Download ${p.fileName}`}><img src={`/api/files/${p.key}`} alt={`${p.character} photo`} loading="lazy" /></a>
                  <span>attach {p.fileName}</span>
                </li>
              ))}
              {!s.image && s.photos.length === 0 && <li className="refs-none">No photo to attach: this is scenery.</li>}
            </ul>
          </li>
        ))}
      </ol>
    </section>
  );
}
