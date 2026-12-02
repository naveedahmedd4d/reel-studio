"use client";

import { useCallback, useEffect, useState } from "react";
import { sendJson } from "../../lib/client";

type Mode = "auto" | "cloud" | "local";
interface Status { mode: Mode; cloudReady: boolean; macOnline: boolean }

const OPTIONS: { id: Mode; title: string; text: string }[] = [
  { id: "auto", title: "Auto (recommended)", text: "Your Mac takes the jobs while its worker is running. When it is not, the cloud takes what it can. Steps that need your Mac (YouTube links, My Studio downloads) wait for it." },
  { id: "cloud", title: "Cloud only", text: "Every job runs on GitHub Actions, so your Mac can stay off. Steps that need the Mac are refused, with a reason." },
  { id: "local", title: "Mac only", text: "Every job waits for your Mac worker. The cloud is never started. The full flow, including downloads, runs on the Mac." },
];

/** Settings: where jobs run. */
export function WorkerPanel() {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => { fetch("/api/settings/worker").then((r) => r.json()).then((d: Status) => setS(d)).catch(() => setError("Could not load the worker setting.")); }, []);
  useEffect(() => { load(); }, [load]);

  if (!s) return <section aria-labelledby="wk-h"><h2 id="wk-h" className="section">Where jobs run</h2><p className="hint">{error || "Loading…"}</p></section>;

  const choose = async (mode: Mode) => {
    setError(""); setBusy(true);
    try { setS(await sendJson<Status>("PUT", "/api/settings/worker", { mode })); } catch (e) { setError(e instanceof Error ? e.message : "failed"); } finally { setBusy(false); }
  };

  return (
    <section aria-labelledby="wk-h">
      <h2 id="wk-h" className="section">Where jobs run</h2>
      <p className="hint">
        Every step of a reel is a job. Pick who runs them: your Mac, the cloud, or both. Files are shared through your file store either way,
        so a reel can start on one and finish on the other.
      </p>
      <p className="worker-status" role="status">
        <span className={`chip ${s.macOnline ? "chip-job-done" : "chip-job-queued"}`}>Mac worker {s.macOnline ? "running" : "not running"}</span>
        <span className={`chip ${s.cloudReady ? "chip-job-done" : "chip-job-queued"}`}>Cloud {s.cloudReady ? "ready" : "not set up"}</span>
      </p>
      <fieldset className="modes-pick" disabled={busy}>
        <legend className="sr">Where jobs run</legend>
        {OPTIONS.map((o) => {
          const off = o.id !== "local" && !s.cloudReady;
          return (
            <label key={o.id} className={`mode-opt ${s.mode === o.id ? "mode-on" : ""} ${off ? "mode-off" : ""}`}>
              <input type="radio" name="worker-mode" checked={s.mode === o.id} disabled={off} onChange={() => void choose(o.id)} />
              <span className="mode-title">{o.title}</span>
              <span className="mode-text">{o.text}</span>
            </label>
          );
        })}
      </fieldset>
      {!s.cloudReady && <p className="hint">The cloud is not set up on this server, so only Mac only is possible. To add it, set CLOUD_WORKER_REPO and CLOUD_WORKER_TOKEN (see docs/CLOUD_WORKER.md).</p>}
      {(s.mode === "auto" || s.mode === "local") && !s.macOnline && (
        <p className="hint">
          To run steps on your Mac, open a terminal in the <code>reel-studio</code> folder and run <code>npm run local:shared</code>: it starts this app and the worker on your Mac together.
          To use this live site instead, run only the worker: <code>STORAGE_DRIVER=blob npm run worker</code>.
        </p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
