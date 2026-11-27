# Reel Studio: complete plan (for review)

Status: **plan only, nothing built.** Written 2026-11-27. Supersedes `PLAN-nextjs-app.md` and `PLAN-reel-studio-hybrid.md`.

## 1. Goal
Find trending videos, pick one as a template, get an auto-written script in the right language (Urdu, English or mixed), make the clips by hand, upload the clips folder, and let the app finish the reel. Target: **2 reels per day**, one person, one Mac.

```text
Discover -> Select -> Analyze (blueprint) -> Write script -> [manual: make clips] -> Upload folder -> Align -> Build -> Final -> Publish checklist
```

## 2. Decisions made
| Topic | Decision |
|---|---|
| Phase 1 hosting | App on `localhost:3000`, **Neon** for state, files on the Mac's disk, local worker process |
| Phase 2 (later) | UI on Vercel, files in object storage (R2 suggested), Mac worker stays |
| Script AI | **Claude Code CLI on your Pro plan** (`claude -p`), behind one `llm()` interface |
| Cheap AI tasks | OpenRouter free models for low-stakes steps (see section 7) |
| Clip generation | **Browser-assisted** on VidoGrid (Grok) with your own Chrome extension, stopping for you at any CAPTCHA, login or block. Manual folder upload always works as a fallback |
| Voice | **New voice from the new script** (clip voice or TTS). Original audio is off by default |
| Discovery | Paste-a-link first, then YouTube, then Instagram and TikTok scrapers; follow channels |

## 3. Decisions still open
1. **Pipeline engine.** The Python project in `ReelsGen` (`reelgen.py`, `lipsync.py`: edge_tts, ffmpeg, silence-based alignment) is the only pipeline I can see. The Swift `tools/reel` from the first plan was not found on this machine. This plan **assumes Python**. If you want Swift, give me its location. Swift tools are Mac-only, which is fine because the worker is a Mac.
2. **Object storage for Phase 2:** R2, Vercel Blob or S3.
3. ~~Instagram and TikTok~~ **Decided:** wired for Apify through an optional `APIFY_TOKEN`. Without the key, paste-a-link works manually.

## 4. Architecture

### Phase 1 (build this first)
```text
Browser -> Next.js on 127.0.0.1:3000
              |-- Neon Postgres: state only
              |-- Reel folders on disk: videos, clips, finals, frame sheets
Worker (`npm run worker`, separate process) polls the Neon `jobs` table and runs the pipeline
```
- **DB holds state, disk holds files.** Rows store relative keys such as `reel-02/clips/G1.mp4`, never absolute paths.
- **The worker is its own process.** The Next.js server only creates jobs and shows status.
- **File access goes through one storage module** (`getFile`, `putFile`, `listClips`).
- **Drift guard:** "Rescan" and a startup check compare DB rows with files (size and hash) and flag anything missing.
- **No login in Phase 1.** Bind to localhost only.
- **Neon:** dev and prod branches, connection string in `.env.local`, ORM with migrations (Drizzle). The app needs internet. Idle free-tier databases pause, so the first request can be slow. Check Neon's current free-tier limits.
- **Backfill script** imports existing reel folders.

### Phase 2 (hybrid, later)
Add: object storage with presigned uploads (Vercel caps request bodies at about 4.5 MB), login plus a worker token, a job-type allowlist, and deploy the UI to Vercel. The DB schema and worker stay as they are. Heavy jobs and Instagram and TikTok downloads stay on the Mac. The Mac must stay on, so use `caffeinate` or a launchd agent. Add storage retention rules.

## 5. Data model (Neon)
| Table | Key fields |
|---|---|
| `sources` | platform, handle or channel URL, follow flag, last_synced_at |
| `candidates` | source_id, platform_video_id, title, views, likes, duration, posted_at, thumbnail, status |
| `reels` | id, slug, candidate_id, language, audio_source (`clip_voice` / `tts` / `original`), state, original_key |
| `beats` | reel_id, version, json (slots, emotions, word budgets) |
| `scripts` | reel_id, version, json (characters, dialogue with per-line `language`, clips, prompts) |
| `clips` | reel_id, slot (G1, G2...), key, duration, speech_segments, warnings |
| `generation_tasks` | reel_id, slot, prompt, reference keys, settings, status, blocked_reason, screenshot_key, attempts, clip_key, updated_at |
| `timelines` | reel_id, version, json (pieces, nudges, captions, speeds) |
| `jobs` | id, type, reel_id, status, payload, log_tail, progress, error, attempts, locked_by, retry_at |
| `worker` | id, last_heartbeat, version |

Reel states: `new -> analyzing -> scripted -> waiting_clips -> aligning -> built -> failed`.
Shared, versioned schemas for `beats`, `script` and `timeline` (zod or JSON Schema) are used by the app, the worker and the CLI's `--json` output. Timeline saves carry a version number (optimistic concurrency). Jobs take a row lock (`FOR UPDATE SKIP LOCKED`).

## 6. Pipeline

### 6.1 Analyze: blueprint, not content
Output `beats.json` from the original video:
- Shot or scene changes in seconds.
- Speech slots: start, end, speaker label, gaps (Whisper timestamps plus silence detection).
- Emotion label per beat, and total length.
- **Word budget per slot** = slot length times the speaking rate of your chosen voice. Measure the rate from your voice. Do not guess it.
- **Language per segment** from Whisper. This handles Urdu, English and mixed.
- Whisper's Urdu is middling, so the transcript is editable. The transcript is used only to derive timings and labels. It is **not** passed to the script writer by default.

### 6.2 Write script (`write_script`)
- Input: `beats.json`, the character list, the language, and a reduced-size contact sheet.
- Prompt: write original dialogue for your own characters and setting, same emotional beat and slot size, no phrases from the original.
- Output: `script.json` with per-line language, clip prompts and reference images.
- Urdu lines: Roman Urdu plus Urdu script in prompts, Roman Urdu in captions. English lines: English throughout.
- **Similarity check** (local, no AI): word n-gram overlap against the original transcript. Above a threshold, flag the line for a rewrite.
- Validate against the schema, retry at most once.

### 6.3 Clips (manual, then automatic)
- The Script screen gives one card per clip: Copy prompt, reference images in upload order, VidoGrid checklist, and the file name to save as.
- Rules kept from the current routine: Grok references are the 9:16 crops, clips must be generated with **Audio On**, and VidoGrid deletes history after 7 days, so save clips immediately.
- Upload the folder (`G1.mp4, G2.mp4...`). Ambiguous names go to a picker. The reel waits in `waiting_clips` until you return.
- When complete: `ingest_clips -> align -> build` runs automatically.

### 6.4 Align and build
- `align` places each clip so its measured speech start lands on the original's slot start. It splits at silences when pauses differ, squeezes pauses first, and stretches speech only as a last resort (speed up to 1.3). The existing `lipsync.py` is the starting point.
- **Success metric:** mean offset between each clip's speech start and the original's slot start, in ms. Pass is under about 100 ms on every line. Test on at least two finished reels.
- `build`: 1080x1920 at 30 fps, loudness levelled, gold captions at spoken times.
- **Audio:** mixes clip voice or TTS. The original audio is excluded unless `audio_source = original`.

### 6.5 Browser-assisted clip generation (Chrome extension + "Needs you" inbox)
This replaces "VidoGrid stays fully manual". The extension does the repetitive clicking inside **your own logged-in Chrome**, and the app shows progress. **Whenever the site blocks it, the extension stops and asks you.** It never tries to solve or get around a CAPTCHA, a Cloudflare check or a login. You do that in the tab.

**Check first:** whether VidoGrid (or Grok Imagine) has an official API or a documented way to automate. An API would be more reliable than an extension. Also read VidoGrid's terms, because automating a site can break them and risk the account.

```text
Next.js app (localhost) <-> Neon: generation_tasks
        ^                       ^
        | HTTP (token)          | status + screenshots
Chrome extension (MV3, only on the VidoGrid domain)
   polls the local app for the next task, drives the VidoGrid page, reports each step
```

**What the extension does for one clip (one task at a time):**
1. Opens or reuses the VidoGrid tab.
2. Uploads the reference images in order (@image1, @image2...) from the 9:16 crops.
3. Pastes the prompt and sets Grok Imagine Video 1.5, 9:16, 720p, 6s, Audio On.
4. Presses Generate, waits for the result, and checks it finished.
5. Fetches the result video with your session and streams it to `POST /api/ext/clip` on the local app, which saves it as `clips/G<n>.mp4`.
6. The worker validates it (shape, length, audio present). The task goes to `done`.

**Task states:** `queued -> opening -> uploading_refs -> submitting -> generating -> downloading -> done`.
**Blocked states:** `needs_login`, `needs_captcha`, `needs_human` (any unexpected page or missing element), `out_of_credits`, `failed`.

**What happens when it is blocked:**
- The extension stops, captures a screenshot of the tab, and sets the task to a blocked state with a reason.
- The app shows it in a **Needs you** inbox (a badge in the header, plus a card on the reel) with the reason, the screenshot, an **Open tab** button, and a **Resume** button.
- You solve the CAPTCHA or log in, in the real tab. The extension detects that the page is clear again (or you press Resume) and continues the same task.
- A desktop notification and a sound alert you when something needs you, so you don't have to watch the screen.

**Safety and cost limits:**
- Concurrency of 1, and a visible pause between tasks. This is for reliability and to respect the site, not to avoid detection.
- **No automatic retry loops.** Each generation can cost credits, so allow at most one retry per clip, and a daily cap on generations that you set.
- A confirm step before the first run on a reel, showing how many generations it will submit.
- The extension only runs on the VidoGrid domain, talks only to `127.0.0.1`, and sends a token the app generates. It never reads or stores your password.
- Page selectors live in one config file, so a site redesign means editing a few lines, not code. A "dry run" mode fills the form without pressing Generate.
- **The manual path stays.** Uploading a clips folder always works, so a broken extension never blocks a reel. VidoGrid history is deleted after 7 days, so the extension saves each result as soon as it finishes.

**Fragility to expect:** the site's page layout will change and break selectors, and the site may add new checks. Plan to fix the config now and then. This is the least stable part of the system.

## 7. AI layer (one interface)
```text
llm({ task, input, schema }) -> validated JSON
   backends: claude-cli | openrouter | anthropic-api (later)
   a per-task setting picks the backend, with automatic fallback on failure or rate limit
```
| Task | Backend |
|---|---|
| `write_script` | Claude CLI (Pro) |
| Transcript clean-up | OpenRouter free |
| Roman Urdu captions from Urdu script | OpenRouter free |
| Rewrite after validation failure | OpenRouter free first, then Claude |
| Frame description (optional) | OpenRouter free vision model, to save Pro quota |

- **Claude CLI:** official CLI, logged in as you, for your own use only. Never copy the login token elsewhere. Read Anthropic's current usage terms for Pro.
- **Quota:** Pro limits are shared with your chats and coding. Two reels a day should be light if the job is light (one contact sheet, transcript as text, JSON-only reply). **Measure the first real reel** to confirm. If the CLI reports a limit, set the job to `waiting_for_quota` with a retry time. Do not fail it.
- **OpenRouter:** free models change and are rate-limited, Urdu quality varies, and free endpoints may log prompts, so send no private data. Pick models from the current list and test Urdu samples. Key in `.env.local`, never committed.
- Whisper, ffmpeg, align, build and discovery use no AI quota.

## 8. Discovery
| Platform | Method | Runs on |
|---|---|---|
| Paste-a-link | Always available, all platforms | Worker |
| YouTube | Data API v3 (`mostPopular`, channel uploads) | Cron or worker |
| Instagram | Scraper (Apify or `yt-dlp`), fragile | Worker |
| TikTok | Scraper (Apify or `yt-dlp`), fragile | Worker |

- **Keys are optional and each feature degrades to manual.** The app checks for the key at start and shows each source as "automatic" or "manual":
  - `APIFY_TOKEN` set: Instagram and TikTok channels sync automatically through Apify.
  - `APIFY_TOKEN` empty: Instagram and TikTok sources are manual. You paste a link and the worker downloads it.
  - `YOUTUBE_API_KEY` set: the YouTube feed and channel sync work. Empty: paste-a-link only.
  - `OPENROUTER_API_KEY` empty: cheap tasks use the Claude CLI or are skipped.
- A `sources` list: add channels and handles, toggle follow. A scheduled sync ranks new videos by views and recency.
- The Discover screen shows thumbnail, views, age and duration, with "Use as template".
- Scrapers will break and can get an account blocked. Downloading may break platform terms.
- The original video stays private as an analysis input and is never uploaded.

## 9. Screens
1. **Discover** (`/`): trending feed and paste-a-link.
2. **Sources** (`/sources`): channels and handles, follow toggle.
3. **Reels** (`/reels`): cards with state and worker-online status.
4. **Script** (`/reel/[id]/script`): detected language, editable transcript, beats table, dialogue table, clip cards, similarity warnings.
5. **Clips** (`/reel/[id]/clips`): folder drop, warnings for missing, wrong-shape or no-audio clips, auto-run when complete.
6. **Timeline** (`/reel/[id]/timeline`): fix-up tool. Nudge in 0.05 s steps, split, speed (max 1.3), caption editing, low-res preview.
7. **Final** (`/reel/[id]/final`): player, check sheet, downloads, "line is off" quick fix, pre-publish checklist.
8. **Generate** (`/reel/[id]/generate`): one row per clip with its task state, step log, latest screenshot, and Start, Pause and Retry buttons. Shows today's generation count against the cap.
9. **Needs you** (header badge and `/inbox`): every blocked task across reels, with reason, screenshot, Open tab and Resume.

## 10. Publishing checklist (shown on Final)
- [ ] Original audio excluded (or deliberately enabled)
- [ ] Similarity check passed
- [ ] New characters, setting, wording and ending
- [ ] AI-content label ready (YouTube and Instagram disclosure options)
- [ ] Source link and changes recorded
- [ ] Original video not uploaded

The plan is not legal advice. Remade viral content can still draw takedowns or demonetization even when the visuals are new.

## 11. Build order
0. **Gate:** prove the chosen engine can rebuild one finished reel from its script and clips with matching output.
1. **Schemas:** `beats`, `script`, `timeline`. Backfill existing reels. Add `--json` output to the CLI.
2. **Neon and worker skeleton:** tables, job queue, heartbeat, a no-op job round trip.
3. **`llm()` interface:** Claude CLI backend first. **Measure quota on one real reel.**
4. **Analyze:** Whisper, language detection, `beats.json`, word budgets.
5. **Write script:** blueprint-only prompt, similarity check, schema validation, Script screen.
6. **Align:** with the offset metric, tested on two reels.
7. **Clips and Final screens:** folder upload, automatic ingest, align and build, player, downloads. This closes the full loop.
7b. **Browser-assisted generation:** first check for an official API and read the terms. Then build the `generation_tasks` table, the extension (dry run first), the local clip-upload endpoint, the Generate screen and the Needs you inbox. Test on one clip, then one full reel. The folder-upload path from step 7 stays as the fallback.
8. **Discover and Sources:** paste-a-link, then YouTube, then Instagram and TikTok.
9. **Timeline editor:** low-res preview, nudge, split, captions.
10. **OpenRouter backend** for cheap tasks.
11. **End-to-end test:** recreate a finished reel entirely in the app and compare it with the approved final.
12. **Phase 2 (optional):** storage, login, Vercel deploy.

## 12. Risks
- **`align` is the hardest part.** If accuracy is low, the Timeline editor becomes the main workflow.
- **Pro quota** is shared with your other Claude use. Measure early. The API is the fallback.
- **Free-model Urdu quality** is uncertain. Test before relying on it.
- **Scrapers break** and platform terms may forbid scraping.
- **The Mac must stay on** for jobs.
- **Disk fills up.** Add a cleanup action for old originals and intermediates.
- **Copyright and platform policy** risk remains even with new audio and dialogue.
- **Neon needs internet,** and idle databases can be slow to wake.
- **The VidoGrid extension is the most fragile piece.** Layout changes break it, new bot checks will stop it (by design, it asks you), and automating the site may break its terms and put the account at risk. Credits can also be wasted by a bad prompt, hence the caps and no auto-retry loops.
