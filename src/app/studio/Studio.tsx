"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { postJson } from "../../lib/client";
import { recentlyCreated } from "../../discover/notice";
import { JobsPanel } from "../reel/[slug]/JobsPanel";
import type { JobsData } from "../reel/[slug]/use-jobs";
import { Feed, type Candidate } from "../discover/Feed";
import { usePoll } from "../discover/use-poll";

const ACTIVE = new Set(["queued", "running", "waiting_for_quota"]);

export function Studio() {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const jobs = usePoll<JobsData>("/api/discover/jobs", (d) => d.jobs.some((j) => ACTIVE.has(j.status)));
  const busy = () => !!jobs.data?.jobs.some((j) => ACTIVE.has(j.status));
  const list = usePoll<{ candidates: Candidate[] }>("/api/studio", busy);
  const refresh = () => { void jobs.reload(); void list.reload(); };

  const openedAt = useRef(Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 2000); return () => clearInterval(t); }, []);
  const created = recentlyCreated(jobs.data?.jobs ?? [], openedAt.current, now, closed);

  return (
    <>
      <form className="inline-form wide" onSubmit={async (e) => {
        e.preventDefault(); setError("");
        try { await postJson("/api/discover/link", { url }); setUrl(""); refresh(); } catch (err) { setError(err instanceof Error ? err.message : "failed"); }
      }}>
        <label className="sr" htmlFor="link-in">Video link</label>
        <input id="link-in" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a video link: YouTube, Instagram, TikTok…" required maxLength={500} />
        <button className="btn btn-primary" type="submit">Add to My Studio</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {created.length > 0 && (
        <p className="notice notice-row" role="status">
          <span>Reel created: {created.slice(0, 3).map((s) => <Link key={s} href={`/reel/${s}`}>{s}</Link>).reduce<React.ReactNode[]>((a, x, i) => (i ? [...a, ", ", x] : [x]), [])}.</span>
          <button type="button" className="btn btn-sm" aria-label="Dismiss this message" onClick={() => setClosed(new Set([...closed, ...created]))}>Close</button>
        </p>
      )}
      <Feed mode="studio" items={list.data?.candidates ?? []} onChanged={refresh} />
      <JobsPanel data={jobs.data} title="Activity" />
    </>
  );
}
