"use client";

import type { JobsData } from "./use-jobs";

const LABEL: Record<string, string> = {
  queued: "Queued", running: "Running", done: "Done", failed: "Failed", waiting_for_quota: "Waiting for Claude limit", cancelled: "Cancelled",
};
const NAME: Record<string, string> = {
  analyze: "Analyze", write_script: "Write script", ingest_clips: "Check clips", align: "Align", build: "Build final", preview: "Preview",
  fetch_link: "Read link", sync_source: "Sync channel", download_video: "Download video", download_audio: "Download voice", voice_script: "Write script from voice", voice_reel: "Make reel from voice", viral_run: "Daily viral list",
};

export function JobsPanel({ data, title = "Activity" }: { data: JobsData | null; title?: string }) {
  const jobs = data?.jobs ?? [];
  return (
    <section aria-labelledby="jobs-h">
      <h2 id="jobs-h" className="section">{title}</h2>
      {data && data.worker.cloud && (
        <p className="hint">
          {data.worker.mode === "auto"
            ? (data.worker.online ? "Your Mac worker is running and takes the jobs. If it stops, the cloud takes over." : "Jobs run in the cloud (a GitHub Actions run, about a minute to begin). Steps that need your Mac wait until its worker is running.")
            : "Jobs run in the cloud. Each one starts a GitHub Actions run, which can take a minute to begin."}
        </p>
      )}
      {data && !data.worker.online && !data.worker.cloud && (
        <p className="notice" role="alert">
          The worker is offline, so jobs will wait. Start it in a terminal: <code>npm run worker</code>
        </p>
      )}
      {jobs.length === 0 ? (
        <p className="empty">Nothing has run yet.</p>
      ) : (
        <ul className="jobs">
          {jobs.map((j) => (
            <li key={j.id} className="job">
              <div className="job-head">
                <strong>{NAME[j.type] ?? j.type}</strong>
                <span className={`chip chip-job-${j.status}`}>{LABEL[j.status] ?? j.status}</span>
                {j.status === "running" && j.progress != null && (
                  <div className="progress progress-sm" role="progressbar" aria-valuenow={Math.round(j.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                    <span style={{ transform: `scaleX(${j.progress})` }} />
                  </div>
                )}
              </div>
              {j.error && j.status !== "done" && <p className="error">{j.error}</p>}
              {j.status === "waiting_for_quota" && j.retryAt && <p className="job-note">Retrying at {new Date(j.retryAt).toLocaleTimeString()}</p>}
              {j.logTail && (
                <details>
                  <summary>Log</summary>
                  <pre className="log">{j.logTail}</pre>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
