"use client";

import Link from "next/link";
import { useState } from "react";
import { postJson } from "../../lib/client";
import { JobsPanel } from "../reel/[slug]/JobsPanel";
import type { JobsData } from "../reel/[slug]/use-jobs";
import { Feed, type Candidate } from "./Feed";
import { Sources, type Source } from "./Sources";
import { usePoll } from "./use-poll";

const ACTIVE = new Set(["queued", "running", "waiting_for_quota"]);

export function Discover() {
  const [sort, setSort] = useState("viral");
  const [platform, setPlatform] = useState("");
  const [scope, setScope] = useState("");
  const [pk, setPk] = useState(false);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const jobs = usePoll<JobsData>("/api/discover/jobs", (d) => d.jobs.some((j) => ACTIVE.has(j.status)));
  const feed = usePoll<{ candidates: Candidate[]; modes: Record<string, string> }>(`/api/discover?sort=${sort}&platform=${platform}&scope=${scope}&pk=${pk ? 1 : 0}`, () => !!jobs.data?.jobs.some((j) => ACTIVE.has(j.status)));
  const src = usePoll<{ sources: Source[] }>("/api/sources", () => !!jobs.data?.jobs.some((j) => ACTIVE.has(j.status)));
  const refresh = () => { void jobs.reload(); void feed.reload(); void src.reload(); };

  const created = (jobs.data?.jobs ?? []).flatMap((j) => (j.type === "download_video" && j.status === "done" ? [/created reel '([a-z0-9-]+)'/.exec(j.logTail)?.[1]] : [])).filter(Boolean) as string[];

  return (
    <>
      <form className="inline-form wide" onSubmit={async (e) => {
        e.preventDefault(); setError("");
        try { await postJson("/api/discover/link", { url }); setUrl(""); refresh(); } catch (err) { setError(err instanceof Error ? err.message : "failed"); }
      }}>
        <label className="sr" htmlFor="link-in">Video link</label>
        <input id="link-in" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a video link: YouTube, Instagram, TikTok…" required maxLength={500} />
        <button className="btn btn-primary" type="submit">Add to feed</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {created.length > 0 && (
        <p className="notice">Reel created: {created.slice(0, 3).map((s) => <Link key={s} href={`/reel/${s}`}>{s}</Link>).reduce<React.ReactNode[]>((a, x, i) => (i ? [...a, ", ", x] : [x]), [])}. Analyzing has started.</p>
      )}
      <Feed items={feed.data?.candidates ?? []} sort={sort} onSort={setSort} platform={platform} onPlatform={setPlatform} scope={scope} onScope={setScope} pk={pk} onPk={setPk} onChanged={refresh} />
      <Sources sources={src.data?.sources ?? []} modes={feed.data?.modes ?? {}} onChanged={refresh} />
      <JobsPanel data={jobs.data} title="Activity" />
    </>
  );
}
