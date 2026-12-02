"use client";

import type { JobsData } from "../reel/[slug]/use-jobs";
import { AutoRuns } from "../discover/AutoRuns";
import { usePoll } from "../discover/use-poll";
import { AccountPanel } from "./AccountPanel";
import { ApifyPanel } from "./ApifyPanel";
import { ClipSitePanel } from "./ClipSitePanel";
import { GatewayPanel } from "./GatewayPanel";
import { WorkerPanel } from "./WorkerPanel";

export function SettingsView() {
  const jobs = usePoll<JobsData>("/api/discover/jobs");
  return (
    <>
      <WorkerPanel />
      <AutoRuns workerOnline={jobs.data?.worker.online ?? false} onChanged={() => void jobs.reload()} />
      <ClipSitePanel />
      <div className="settings-cols">
        <GatewayPanel />
        <ApifyPanel />
        <AccountPanel />
      </div>
    </>
  );
}
