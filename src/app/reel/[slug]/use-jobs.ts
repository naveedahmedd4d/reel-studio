"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

export interface JobRow {
  id: number; type: string; status: string; progress: number | null; logTail: string; error: string | null; retryAt: string | null;
  updatedAt?: string | null;
}
export interface JobsData { worker: { online: boolean; cloud?: boolean; mode?: "auto" | "cloud" | "local" }; jobs: JobRow[] }

const ACTIVE = new Set(["queued", "running", "waiting_for_quota"]);

/** Poll a reel's jobs (fast while something runs). When a job finishes, refresh the page data. */
export function useJobs(slug: string) {
  const router = useRouter();
  const [data, setData] = useState<JobsData | null>(null);
  const seen = useRef<Map<number, string>>(new Map());

  const load = useCallback(async () => {
    const res = await fetch(`/api/reels/${slug}/jobs`, { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return null;
    const next = (await res.json()) as JobsData;
    let finished = false;
    for (const j of next.jobs) {
      const before = seen.current.get(j.id);
      if (before && ACTIVE.has(before) && !ACTIVE.has(j.status)) finished = true;
      seen.current.set(j.id, j.status);
    }
    setData(next);
    if (finished) router.refresh();
    return next;
  }, [slug, router]);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const d = await load();
      if (stop) return;
      timer = setTimeout(tick, d?.jobs.some((j) => ACTIVE.has(j.status)) ? 1500 : 6000);
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [load]);

  return { data, refresh: load, active: (type: string) => !!data?.jobs.some((j) => j.type === type && ACTIVE.has(j.status)) };
}
