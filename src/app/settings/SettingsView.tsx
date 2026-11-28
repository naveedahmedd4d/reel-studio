"use client";

import type { JobsData } from "../reel/[slug]/use-jobs";
import { AutoRuns } from "../discover/AutoRuns";
import { usePoll } from "../discover/use-poll";
import { AccountPanel } from "./AccountPanel";

export function SettingsView() {
  const jobs = usePoll<JobsData>("/api/discover/jobs");
  return (
    <>
      <AutoRuns workerOnline={jobs.data?.worker.online ?? false} onChanged={() => void jobs.reload()} />
      <AccountPanel />
    </>
  );
}
