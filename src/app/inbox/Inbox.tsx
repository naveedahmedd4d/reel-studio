"use client";

import { useState } from "react";
import { postJson } from "../../lib/client";
import { usePoll } from "../discover/use-poll";

interface Task {
  id: number; reelSlug: string; reelTitle: string | null; slot: string; status: string; blockedReason: string | null;
  screenshotKey: string | null; updatedAt: string; attempts: number;
}
const TITLE: Record<string, string> = {
  needs_captcha: "A check needs you", needs_login: "Sign in needed", needs_human: "Something unexpected", out_of_credits: "Out of credits",
};
const HELP: Record<string, string> = {
  needs_captcha: "Solve the check in the VidoGrid tab. The extension will notice and carry on, or press Resume.",
  needs_login: "Sign in to the site in the same Chrome window, then press Resume. The extension never sees your password.",
  needs_human: "The page did not look as expected. Check the tab, fix it by hand if you can, then Resume, or Retry from the start.",
  out_of_credits: "Top up your credits on the site, then Retry. The extension will not retry on its own.",
};

export function Inbox() {
  const { data, reload } = usePoll<{ tasks: Task[]; siteUrl: string | null }>("/api/generation", (d) => d.tasks.length > 0);
  const [error, setError] = useState("");
  const act = async (id: number, action: string) => {
    setError("");
    try { await postJson(`/api/generation/${id}/${action}`, {}); await reload(); } catch (e) { setError(e instanceof Error ? e.message : "failed"); }
  };
  const tasks = data?.tasks ?? [];
  if (data && tasks.length === 0) return <p className="empty">Nothing needs you. When the extension hits a check, a login or a surprise, it stops and shows up here.</p>;
  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="inbox">
        {tasks.map((t) => (
          <li key={t.id} className="inbox-item">
            <div>
              <p className="inbox-head"><span className="chip chip-missing">{TITLE[t.status] ?? t.status}</span> <strong>{t.reelTitle ?? t.reelSlug}</strong> · {t.slot}</p>
              <p>{t.blockedReason ?? HELP[t.status]}</p>
              <p className="hint">{HELP[t.status]}</p>
              <div className="btn-row">
                {data?.siteUrl && <a className="btn btn-sm" href={data.siteUrl} target="_blank" rel="noreferrer noopener">Open the site</a>}
                <button className="btn btn-primary btn-sm" onClick={() => act(t.id, "resume")}>Resume</button>
                <button className="btn btn-sm" onClick={() => act(t.id, "retry")} disabled={t.attempts >= 3}>Retry</button>
                <button className="btn btn-sm" onClick={() => act(t.id, "cancel")}>Cancel</button>
              </div>
            </div>
            {t.screenshotKey && <img className="shot" src={`/api/files/${t.screenshotKey}?v=${encodeURIComponent(t.updatedAt)}`} alt={`Screenshot of the tab for ${t.slot}`} />}
          </li>
        ))}
      </ul>
    </>
  );
}
