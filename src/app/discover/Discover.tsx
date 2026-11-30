"use client";

import Link from "next/link";
import { useState } from "react";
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
  const jobs = usePoll<JobsData>("/api/discover/jobs", (d) => d.jobs.some((j) => ACTIVE.has(j.status)));
  const feed = usePoll<{ candidates: Candidate[]; modes: Record<string, string> }>(`/api/discover?sort=${sort}&platform=${platform}&scope=${scope}&pk=${pk ? 1 : 0}`, () => !!jobs.data?.jobs.some((j) => ACTIVE.has(j.status)));
  const src = usePoll<{ sources: Source[] }>("/api/sources", () => !!jobs.data?.jobs.some((j) => ACTIVE.has(j.status)));
  const refresh = () => { void jobs.reload(); void feed.reload(); void src.reload(); };

  return (
    <>
      <Feed items={feed.data?.candidates ?? []} filters={{ sort, onSort: setSort, platform, onPlatform: setPlatform, scope, onScope: setScope, pk, onPk: setPk }} onChanged={refresh} />
      <p className="hint">The daily TikTok and Instagram lists, and how many videos each run asks for, are set in <Link href="/settings">Settings</Link>.</p>
      <Sources sources={src.data?.sources ?? []} modes={feed.data?.modes ?? {}} onChanged={refresh} />
      <JobsPanel data={jobs.data} title="Activity" />
    </>
  );
}
