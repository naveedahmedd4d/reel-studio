"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { sendJson } from "../lib/client";

type Mode = "idle" | "rename" | "confirm";

/** Rename and delete buttons for one reel. After a delete, `after="home"` returns to the reels list (used on the reel's own page). */
export function ReelActions({ slug, title, after = "refresh" }: { slug: string; title: string; after?: "refresh" | "home" }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("idle");
  const [draft, setDraft] = useState(title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const renameBtn = useRef<HTMLButtonElement>(null);
  const api = `/api/reels/${slug}`;

  const close = () => { setMode("idle"); setError(""); setDraft(title); requestAnimationFrame(() => renameBtn.current?.focus()); };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "failed"); } finally { setBusy(false); }
  };

  const save = () => run(async () => {
    await sendJson("PATCH", api, { title: draft });
    setMode("idle");
    router.refresh();
  });
  const remove = () => run(async () => {
    await sendJson("DELETE", api);
    if (after === "home") router.push("/reels");
    router.refresh();
  });

  return (
    <div className="reel-actions">
      {mode === "idle" && (
        <div className="btn-row">
          <button ref={renameBtn} type="button" className="btn btn-sm" onClick={() => { setDraft(title); setMode("rename"); }}>Rename</button>
          <button type="button" className="btn btn-sm btn-danger" onClick={() => setMode("confirm")}>Delete</button>
        </div>
      )}
      {mode === "rename" && (
        <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <label className="sr" htmlFor={`title-${slug}`}>Reel title</label>
          <input id={`title-${slug}`} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={120} required autoFocus
            onKeyDown={(e) => { if (e.key === "Escape") close(); }} />
          <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !draft.trim() || draft.trim() === title}>Save</button>
          <button className="btn btn-sm" type="button" onClick={close} disabled={busy}>Cancel</button>
        </form>
      )}
      {mode === "confirm" && (
        <div role="alertdialog" aria-label={`Delete ${title}`} className="confirm">
          <p>Delete <strong>{title}</strong>? Its clips and renders are moved to the <code>.reel-studio-trash</code> folder, not erased.
            The reel's steps and jobs are removed from the app.</p>
          <div className="btn-row">
            <button className="btn btn-sm btn-danger" type="button" onClick={() => void remove()} disabled={busy} autoFocus>Yes, delete</button>
            <button className="btn btn-sm" type="button" onClick={close} disabled={busy}>Cancel</button>
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
