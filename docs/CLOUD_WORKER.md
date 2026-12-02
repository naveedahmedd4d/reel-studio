# Running the worker in the cloud (no Mac)

The worker does the real work: analyze, writing, narrator voices, aligning and building the video. In cloud mode it runs on GitHub Actions.
Pressing a step on the site queues the job **and starts a workflow run**; the run claims every job it can do, then ends. It never runs on a timer,
so it uses no Actions minutes while idle.

```
you press a step --> site queues the job --> site asks GitHub to run worker.yml --> runner pulls files from Blob,
runs the job, pushes results to Blob --> page shows the result
```

## Set it up once

1. **Repository secrets** (GitHub repo, Settings, Secrets and variables, Actions):
   - `DATABASE_URL` (Neon connection string)
   - `BLOB_READ_WRITE_TOKEN` (your Vercel Blob store)
   - `SETTINGS_ENCRYPTION_KEY` (same value as on the site; it opens the gateway key saved in Settings)
2. **A GitHub token for the site**: GitHub, Settings, Developer settings, Fine-grained tokens. Resource: only this repository. Permission: **Actions: Read and write**. Nothing else.
3. **On Vercel** add `CLOUD_WORKER_REPO` (`owner/name`) and `CLOUD_WORKER_TOKEN` (that token), then redeploy.
4. **Settings in the app**: turn on the Claude LLM gateway (see GATEWAY.md). The runner has no Claude on a computer, so the writing steps need the gateway.

With both Vercel variables set the site is in **cloud mode**: the header says "Cloud worker", and steps that only work on a Mac are refused with a reason.

## What runs where

| In the cloud | Still needs your Mac |
|---|---|
| analyze (Whisper is installed on the runner for it), writing the script and story (via the gateway), narrator voices, ingest clips, align, build, preview | getting YouTube captions (YouTube blocks cloud servers: paste the text instead), Discover, My Studio, voice download |

## Good to know

- **Start-up time:** a run takes about a minute to begin, plus installing tools (about 2 minutes), and analyze adds the Whisper install and model download. Jobs show the progress.
- **Allowance:** Linux runners are free up to your monthly minutes (2,000 on the free plan for private repositories). A run is capped at 40 minutes. A short build run is a few minutes.
- **If a run does not start:** the job's log says `could not start the cloud worker: ...` with the reason (usually the token). You can also start a run by hand: GitHub, Actions, cloud-worker, Run workflow.
- **One run at a time.** Several quick presses are fine: the run that is already going claims the new jobs too, and one more is queued behind it.
- **Writing jobs that wait for a retry** (the gateway's rate limit) are picked up the next time any run starts.
- **Your Mac still works** exactly as before: `STORAGE_DRIVER=blob npm run worker`. Leave the two Vercel variables unset to stay in local mode.
