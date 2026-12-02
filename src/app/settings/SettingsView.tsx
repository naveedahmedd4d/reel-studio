"use client";

import type { JobsData } from "../reel/[slug]/use-jobs";
import { AutoRuns } from "../discover/AutoRuns";
import { usePoll } from "../discover/use-poll";
import { AccountPanel } from "./AccountPanel";
import { ClipSitePanel } from "./ClipSitePanel";
import { GatewayPanel } from "./GatewayPanel";
import { TokensPanel } from "./TokensPanel";

export function SettingsView() {
  const jobs = usePoll<JobsData>("/api/discover/jobs");
  return (
    <>
      <AutoRuns workerOnline={jobs.data?.worker.online ?? false} onChanged={() => void jobs.reload()} />
      <ClipSitePanel />
      <GatewayPanel />
      <TokensPanel />
      <AccountPanel />
    </>
  );
}
