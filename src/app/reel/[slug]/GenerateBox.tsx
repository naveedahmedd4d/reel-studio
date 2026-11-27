"use client";

import { useState } from "react";
import { postJson } from "../../../lib/client";
import { usePoll } from "../../discover/use-poll";

interface Task { id: number; slot: string; status: string; blockedReason: string | null }
const LABEL: Record<string, string> = {
  queued: "waiting for the extension", opening: "opening", uploading_refs: "uploading pictures", submitting: "submitting", generating: "generating",
  downloading: "downloading", done: "done", needs_login: "needs you: sign in", needs_captcha: "needs you: check", needs_human: "needs you", out_of_credits: "out of credits", failed: "failed",
};
const RUNNING = new Set(["queued", "opening", "uploading_refs", "submitting", "generating", "downloading"]);

/** Hand the clips to the Chrome extension. It makes them one at a time on the site and stops when something needs you. */
export function GenerateBox({ slug, hasScript, missing }: { slug: string; hasScript: boolean; missing: number }) {
  const { data, reload } = usePoll<{ tasks: Task[] }>(`/api/reels/${slug}/generate`, (d) => d.tasks.some((t) => RUNNING.has(t.status)));
  const [error, setError] = useState("");
  const tasks = data?.tasks ?? [];
  const latest = [...new Map(tasks.map((t) => [t.slot, t])).values()];
  const running = latest.some((t) => RUNNING.has(t.status));

  async function start() {
    if (!window.confirm(`Queue ${missing} clip${missing === 1 ? "" : "s"} for the extension? Each one may use credits on the site.`)) return;
    setError("");
    try { await postJson(`/api/reels/${slug}/generate`, {}); await reload(); } catch (e) { setError(e instanceof Error ? e.message : "failed"); }
  }
  return (
    <div className="gen">
      <p className="hint">Or let the Chrome extension make them on the site for you (see <code>extension/README.md</code>). It stops for checks and sign-ins and asks you in <a href="/inbox">Needs you</a>.</p>
      <button type="button" className="btn btn-sm" onClick={start} disabled={!hasScript || missing === 0 || running}>
        {running ? "Extension working…" : missing === 0 ? "No clips missing" : `Generate ${missing} clip${missing === 1 ? "" : "s"} with the extension`}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
      {latest.length > 0 && (
        <ul className="slots">
          {latest.map((t) => (
            <li key={t.slot} className={`slot ${t.status === "done" ? "slot-ready" : ""}`}>
              <strong>{t.slot}</strong><span>{LABEL[t.status] ?? t.status}</span>{t.blockedReason && <em>{t.blockedReason}</em>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
