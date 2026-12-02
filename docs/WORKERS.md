# Where jobs run: your Mac, the cloud, or both

Every step of a reel is a job. Settings, **Where jobs run**, decides who runs them.

| Mode | What happens |
|---|---|
| **Auto** (recommended) | While your Mac worker is running it takes the jobs, and no GitHub run is started. When it is not running, the cloud takes the jobs it can. Steps that need the Mac (YouTube links, My Studio downloads, voice downloads) are always accepted and wait for the Mac worker. |
| **Cloud only** | Every job runs on GitHub Actions. Steps that need the Mac are refused with a reason. |
| **Mac only** | Every job waits for your Mac worker. The cloud is never started. |

Without `CLOUD_WORKER_REPO` and `CLOUD_WORKER_TOKEN` (see CLOUD_WORKER.md) only **Mac only** is possible.
In Auto, a writing step (story, script) goes to the cloud only when the Claude gateway is turned on in Settings, because the cloud has no Claude of its own. Otherwise it waits for the Mac.

## One command on your Mac

```bash
npm run local            # the website (http://127.0.0.1:3000) and the worker, files in DATA_DIR on this computer
npm run local:shared     # the same, but files live in the shared file store (Vercel Blob), exactly like the live site
```

Options: `npm run local -- --prod` (build first, then the faster production server), `--port 3100`, `--no-worker`.
The worker runs every kind of job: analyze, scripts, voices, clips, builds, YouTube links, My Studio downloads and the daily lists.
It checks `ffmpeg`, the Python tools and `yt-dlp` first and tells you what is missing. Press **Ctrl-C** once to stop: the worker finishes its current job first. Press it again to stop at once.

- **Use `local:shared` when you also use the live site**, so both see the same files. A reel can then start on the Mac and finish in the cloud, or the other way round.
  It needs `BLOB_READ_WRITE_TOKEN` and `SETTINGS_ENCRYPTION_KEY` in `.env.local`.
- **Use plain `local` for Mac-only work**, with nothing in the cloud. Its files stay in `DATA_DIR`, so reels made on the live site are not visible there.
- **Only the worker** (to serve the live site from your Mac): `STORAGE_DRIVER=blob npm run worker`.

The Mac worker reports in every few seconds. Auto mode uses that to know your Mac is running, so leave the terminal open while you want jobs to run on it.

## Good to know

- Pasting a video link or using a video as a template downloads it on the Mac and uploads it to the file store, so a cloud or live-site analyze can find it.
- Voice downloads (the `audio` folder) stay on the Mac; they can be over 100 MB.
- If you switch Auto to Mac only while jobs are waiting, they stay queued until the Mac worker runs.
