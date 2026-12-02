# Reel Studio

Local-first app for remaking trending reels: discover, blueprint, script, clips, align, build.

Plan: [docs/PLAN.md](docs/PLAN.md)

## Setup

Copy `.env.example` to `.env.local` and fill in `DATABASE_URL` (Neon).
Optional keys (`APIFY_TOKEN`, `YOUTUBE_API_KEY`, `OPENROUTER_API_KEY`) can stay empty; those features fall back to manual.

## Step 0 gate

```bash
cd pipeline && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python gate.py --source /path/to/ReelsGen --project office-skit
.venv/bin/python -m pytest tests
```

Rebuilds a finished reel in a temp folder and compares it with the approved final (duration, video SSIM, speech timing).

## Whisper (language detection and timings)

Needs Python 3.13 (faster-whisper has no wheels for 3.14 yet). The `small` model (about 480 MB) downloads once on first use.

```bash
cd pipeline && /usr/local/bin/python3.13 -m venv .venv-asr && .venv-asr/bin/pip install -r requirements-asr.txt
```

`analyze` uses it automatically when `pipeline/.venv-asr` exists (set `WHISPER_DISABLED=1` to skip, `WHISPER_MODEL` to change size).
Spoken Urdu is often detected as Hindi, so `transcribe.py` redoes a Hindi or Urdu result as Urdu.
Language per line is read from the writing script (Arabic = Urdu, Latin = English), so Roman Urdu counts as English.

## Commands

| Command | What it does |
|---|---|
| `npm run reel:delete -- <slug> --yes` | Remove a reel's database rows and its `projects/<slug>` folder |
| `npm run dev` | Start the UI at http://127.0.0.1:3000 (reel list, reel detail, worker status) |
| `npm test` | Unit tests (schemas, job logic, llm, analyze, script prompt) |
| `npm run db:migrate` | Apply migrations to Neon |
| `npm run backfill` | Import existing reelgen projects into Neon (idempotent) |
| `npm run worker` | Start the local worker (polls the Neon job queue) |
| `npm run worker:smoke` | Queue behaviour against the real database |
| `npm run llm:smoke` | One tiny real call through the Claude CLI |
| `npm run align:smoke` | ingest_clips then align on a temporary reel, verified by rendering the audio and measuring speech starts |
| `npm run build:smoke` | ingest, align, preview and build on a temporary reel; checks size, length and speech timing of the real output video |
| `npm run pipeline:smoke` | analyze, then write_script, on a temporary reel (one real CLI call) |

## Status

Done: step 0 gate, step 1 schemas/tables/backfill, step 2 job queue and worker, step 3 `llm()` with Claude CLI,
`analyze` (silence-based beats and contact sheet), `write_script` (blueprint-only prompt, copy check),
and the UI: new reel (upload the original), and a reel page with a button per step (analyze, write script,
upload clips, align, preview, build), a live activity list and a video player.
`analyze` now uses Whisper for speech timings and language.
`ingest_clips` (matches G1/scene01/3.mp4 names, checks shape, audio and speech, queues align) and `align`
(clip speech start lands on the original's beat, speed up to 1.3x, silent holds fill gaps, captions at spoken times).
`build` and `preview` render a timeline to 9:16 video with gold captions, frame-exact pieces, loudness levelling
and fades, into `projects/<slug>/renders/` (never over your old finals). Preview is 540x960 and fast.
`/discover`: follow channels and browse a ranked feed (trending = views per day). "Add to My Studio" moves a video out of the feed.
`/studio` (My Studio): paste a video link there too. Each video has "Remake this video" (downloads it, creates the reel and starts analyzing), plus the voice and script buttons below. Works without any key through yt-dlp. Optional keys switch on better sources:
`YOUTUBE_API_KEY` (official API), `APIFY_TOKEN` (Instagram and TikTok). Without a key everything falls back to yt-dlp or pasting links.
`Make the clips` cards (reel page): per clip the prompt to copy (it always names @image1, includes the exact Urdu script plus Roman Urdu or the English line,
and says 9:16), the reference pictures numbered in upload order with download links, the file name to save as, a one-click Copy, and the site settings checklist.
Not yet: background music, TTS-audio reels (`build` refuses them; use reelgen.py), discovery, browser extension.
Known limits: without Whisper, `analyze` falls back to silence detection, which finds few beats under continuous music. Whisper `small` makes spelling mistakes in Urdu, so the transcript should be reviewed (editing UI not built yet).

`align` limits: it matches each clip's first word to its beat and uses speed for length. Pauses inside a clip are not re-timed,
and a clip with speech longer than 1.3x its slot overruns (reported as a warning). Verified on three clips by rendering the audio.

`build` limits: clip-voice reels only, no background music, captions are the script's roman or English text.
Measured on three clips: finished video speech starts within 20 ms of the beats, length exact; a 17 s reel renders in about 23 s (final) or 9 s (preview) on this Mac.

## Login, landing and settings

`/` is a public landing page. Everything else needs a login: the pages (`/reels`, `/discover`, `/new`, `/reel/...`, `/settings`) send you to `/login`, and every API route answers 401 without a valid session.
The first visit to `/login` asks you to **create a password** (8 to 200 characters). It is stored only as a salted scrypt hash in the `app_auth` table (migration `drizzle/0004`), next to the secret that signs session cookies.
A session is a signed, `HttpOnly`, `SameSite=Strict` cookie that lasts 14 days (and is `Secure` when served over https). Five wrong passwords in 15 minutes lock logins for 5 minutes.
Changing the password (Settings, Account) logs every other browser out at once. **Forgot it?** Run `npm run auth:password` in the `reel-studio` folder: it asks for a new password (hidden) and replaces the old one.
Each page checks the session itself, as the Next.js guide advises, because a layout does not run again when you move between pages. `/settings` holds the daily TikTok and Instagram lists (Auto switch, hashtags, videos per hashtag, run hour) and the account section.
The worker and the `npm run` scripts talk to the database directly and do not need a login.

## Running it

Two terminals: `npm run dev` (UI) and `npm run worker` (does the work). The header shows "Worker online" when the worker is running.
The app has no login, so it only answers requests from its own pages on this machine (local Host, same-origin only, no cross-site requests).
Uploads are streamed to disk (original up to 2 GB, clips up to 500 MB each). Only whitelisted media is served, with byte ranges so the player can seek.
Tested end to end: new reel, analyze, write script (browser buttons), clips upload, automatic align, preview playing in the browser.
Not yet: uploading the original and clips was tested with curl, because the browser tool cannot pick files; the page's file picker and drag and drop are untested.

Discover status: tested with a local video link (yt-dlp generic extractor), the button in the browser, download, reel creation and analyze,
and with a real YouTube channel through yt-dlp (20 videos, views, dates, thumbnails). NOT tested: the YouTube Data API and Apify paths (no keys),
and Instagram or TikTok (often need a login or Apify). yt-dlp's date for YouTube lists is approximate. Downloading other people's videos may break
their platform's terms, and remaking them can draw copyright claims: keep the original private and write your own script.

`align` now keeps each clip playing after its last word until the next clip starts (or the original ends), so the picture only freezes when a clip runs out of footage.
The align log shows how long the picture is frozen. Smoke tests refuse to run while a worker is online (they would fight over jobs): stop the worker first.

## Viral feed (country trending)

`/discover` can follow a country's YouTube chart (what YouTube's Trending shows there). Type a two-letter code (default `PK`) next to
"Follow trending". It is stored as a followed source with the handle `trending:PK`, so it needs no database change, and **Sync** reads
the chart through the official API (`videos.list`, `chart=mostPopular`, about 1 quota unit per sync, up to 50 videos). It needs `YOUTUBE_API_KEY`.
While the worker runs, followed trending lists refresh by themselves once they are about 20 hours old (checked every 10 minutes; skipped without a key).
The feed has a **Viral now** sort (views per hour, so a fresh climber beats an old giant), **Per day**, **Newest** and **Most viewed**,
and an **All / Country trending** switch. Try the fetch alone, with no database: `npm run trending:smoke -- PK`.
YouTube's chart for Pakistan includes a lot of global and Indian content, so the feed has an **Any content / Pakistani only** switch.
"Pakistani" is a guess made when a video is synced, in this order: the channel's own country is PK (looked up with one extra `channels.list` call), the video's language is Urdu,
Urdu-only letters in the title or channel name, then Pakistani place or language words (only when the channel set no country). A channel that set another country (India, US...) is dropped unless it writes Urdu.
It judges the channel and language, not the topic, so a Pakistani series posted by a global channel (for example Netflix) is not kept, and Roman-Urdu titles from channels with no country set can be missed.
It needs the migration `drizzle/0002` (four new columns on `candidates`); videos synced before it get their guess on the next sync.

Keys are read from `.env.local` and then `.env`; an empty value (such as `YOUTUBE_API_KEY=` in `.env.local`) counts as unset, so it no longer hides the real key in `.env`.
**Restart `npm run worker` after updating**: the worker only reads the key and the daily refresh code when it starts.

### Daily viral lists on /discover (Auto switch)

The "Daily viral lists" section has a card per platform (TikTok, Instagram): an **Auto daily** on/off switch, the **hashtags** (up to 6), **videos per hashtag** (1 to 100) and the hour the daily run starts.
The numbers show a live cost estimate (about $3.70 per 1,000 TikTok items and $2.60 per 1,000 Instagram items, measured on 2026-11-27) and turn red when a month of runs would pass Apify's free $5.
**Run now** queues one run with the saved numbers. Settings are saved in the `viral_settings` table (migration `drizzle/0003`); Auto starts OFF, with 2 hashtags x 10 each (about $3.80 a month for both).
With Auto on, the worker queues a run once the daily hour has passed and none has run since (it also catches up if the app was off), checking every 10 minutes. It needs `APIFY_TOKEN` and the worker running.
A failed run is recorded on the card and is not retried (a paid run is never repeated by the job queue). **Restart `npm run worker` after updating**, or Auto will do nothing.

### Instagram and TikTok viral clips (one paid Apify run each)

`npm run tiktok:viral` does the same for TikTok (default hashtags `pakistan pakistanitiktok lahore karachi`, actor `clockworks~tiktok-scraper`, override with `APIFY_TIKTOK_ACTOR`),
with the same options, caps and output files (`tiktok-<date>*.json`). Not tested against the live actor either. TikTok's Creative Center lists a country's trending hashtags
(ads.tiktok.com/business/creativecenter, country Pakistan): use those as `--hashtags` for a better list.

Instagram has no country chart, so `npm run ig:viral` makes **one** Apify run over a few hashtags (default `pakistan lahore karachi pakistanireels`,
40 reels each), ranks the reels by views per hour, prints the list, and adds them to the Discover feed (pick "Instagram").
It also writes `<DATA_DIR>/feeds/instagram-YYYY-MM-DD-raw.json` (what Apify returned, saved first because the run is paid) and `instagram-YYYY-MM-DD.json` (the ranking).
Options: `--hashtags a,b --per 60 --min-views 50000 --top 25 --dry --no-save`. `--dry` shows the plan and spends nothing. One run asks for at most hashtags x per items (hard caps: 6 and 100).
Needs `APIFY_TOKEN` in `.env`; check the price in your Apify console. The default actor is `apify~instagram-hashtag-scraper` (override with `APIFY_INSTAGRAM_HASHTAG_ACTOR`).
**Not tested against the live actor yet** (no token): if the first run's field names differ, the raw file shows what to adjust. Scraping Instagram goes against its terms even for public data.

## Download voice (bayan and other talks, in My Studio)

Every card on /discover has a **Download voice** button. It queues a `download_audio` job; the worker uses yt-dlp to fetch only the audio (never the picture) and saves it as an MP3 in `<DATA_DIR>/audio/<platform>-<videoId>.mp3`. When it is done the card shows a player and a **Save voice** link. Pasted links work too, since they are cards as well.

- Needs `ffmpeg` on the PATH for MP3. Without it the original M4A audio is saved instead (plays everywhere, no conversion).
- Size: about 60 MB per hour of speech (MP3 quality 5). Anything over 500 MB is refused.
- The same video always maps to the same file, so pressing twice cannot duplicate it.
- The worker must be running (`npm run worker`) and restarted after updates.
- Use it for your own listening and reference. The recording belongs to whoever made it.

### Script from a voice

Once a voice is saved, the card offers **Write script**. The worker reads the audio with whisper (about as long as the talk lasts, a bit less), then Claude writes a clean script in the speaker's language: title, summary, key points and readable text. **View script** opens it and **Transcript** saves the raw whisper text. Both are kept next to the voice in `<DATA_DIR>/audio/`.

**Make reel** then creates a reel from that script: a 45 second blueprint of 6 speech slots, plus the talk's message as a brief. `write_script` turns the message into dialogue for your characters, in their own words, not a reading of the talk. Only the first 60,000 characters of a very long transcript go to Claude.

## The reel page flow

The reel page is a guided flow, one step at a time: **1 Analyze** (runs by itself after you add the video, then shows length, language, the speaking moments and what was said),
**2 Script** (pick characters with their pictures, create the script, read it, then press Approve), **3 Clips** (prompt cards, then upload), **4 Render** (align, preview, build).
Finished steps fold up to a one-line summary (press View to reopen). Writing the script again needs approving again. Imported reels that already have a script skip step 1.

## Background music

In the Render step, pick a track and a volume: the video is built with the music looped under the whole thing, faded in and out, and pushed down
whenever someone speaks (sidechain ducking). Put royalty-free mp3, m4a or wav files in a `music/` folder inside `DATA_DIR` (or keep `PERSONAL/music.mp3`).
Measured on a real clip: speech level unchanged, quiet gaps went from silence (-61 dB) to music about 20 dB below the speech. Only use music you have the rights to
(YouTube's Audio Library is one safe source), because copyrighted songs trigger claims.

## Cloud worker and file storage

`npm run worker:once` claims queued jobs until the queue is empty (or `--max-jobs` / `--max-minutes` is hit), then exits.
It only takes media jobs by default (`ingest_clips`, `align`, `build`, `preview`); `WORKER_JOB_TYPES` overrides that.
The GitHub Actions workflow (`.github/workflows/worker.yml`) runs it on demand and needs a `DATABASE_URL` repository secret.

A cloud runner has no copy of your files, so jobs go through `src/storage`:

- `STORAGE_DRIVER` empty or `local`: files stay in `DATA_DIR` (the Mac default, nothing changes).
- `STORAGE_DRIVER=dir` with `STORAGE_DIR=/some/folder`: a folder acts as the shared store (for testing, or a mounted drive).
- `STORAGE_DRIVER=blob`: Vercel Blob. Create the store as **private** in the Vercel dashboard (Storage -> Blob), then set
  `BLOB_READ_WRITE_TOKEN` (and leave `BLOB_ACCESS=private`). Blob keeps no custom modified time, so a file's modified time
  there is its upload time; the sync is built to cope with that. Other drivers fail loudly.
- Move files by hand: `npm run storage -- list|push|pull projects/<slug>/` (sync never deletes). Use `push` once to seed a reel.
- Free space: `npm run storage -- delete projects/<slug>/ --keep renders/` shows what would go (a dry run); add `--yes` to delete
  it from the store. It takes one reel folder or one exact file, never `projects/`. It does not touch your local files, and a
  machine that still has them can push them back, so remove the local copy too if you want them gone.
- GitHub Actions: add the `BLOB_READ_WRITE_TOKEN` repository secret and tick `use_storage` when you run the workflow.

Before a reel job the worker pulls `projects/<slug>/` (plus `characters.json` or the chosen music file when the job needs it)
into `DATA_DIR`; after the job succeeds it pushes `projects/<slug>/` back. Only new, resized or newer files move, nothing is
ever deleted on either side, and a failed job pushes nothing. Job code is unchanged: it still reads plain `DATA_DIR` paths.

## Story text (transcript intake)

A reel can carry the text of a story (`projects/<slug>/transcript.txt`). It comes from one of three places, all on the reel page:

- **YouTube link:** queues `fetch_transcript`, which reads only the captions of one video with yt-dlp (uploaded captions first, then
  YouTube's automatic ones), never the video or its audio. It needs the Mac worker: YouTube often blocks cloud servers.
- **Pasted text** or an **uploaded** `.txt`, `.srt` or `.vtt` file. Captions are cleaned: timings, tags, sound cues and the repeats
  in automatic captions are removed, and lines are rejoined into sentences.
- **Edited by hand:** the text box is the source of truth. Saving keeps the old text as `transcript.previous.txt`.

Automatic captions are often wrong, especially in Urdu, so read and fix them. The text is also what the copy check compares scripts against.

## Write from a story

With story text on the reel (see above), the panel "Write from the story" has two steps:

1. `extract_story` keeps only what happens and how it feels, as an outline with no sentences. This is the only step that sees the source wording.
2. `write_story` writes an original script for the characters you pick from the outline alone, at a level of change you choose
   (light: same events, new words; medium: same message, new setting; heavy: only the message). Every line is then compared with the
   source text (3-word overlap above 15% counts as too close) and rewritten up to twice; anything still close is logged as a warning.

Both run on the Mac worker through the Claude CLI. The model runs with no tools, and the source text is fenced as data.
Characters' pronouns from `characters.json` are passed along so roles are cast sensibly. Narrator voices and multi-character scenes are not supported yet.

## AI backends

`LLM_BACKENDS` (comma list) sets which backends run every AI task and in what order; unset keeps the built-in order (the Claude CLI).
`anthropic-api` calls the Anthropic API with `ANTHROPIC_API_KEY`, so it works where the CLI cannot (a cloud runner, Vercel).
It uses `claude-opus-5-5` unless `ANTHROPIC_MODEL` says otherwise, sends images (png, jpg, webp, gif up to 5 MB), turns on the API's
refusal fallback, treats a rate limit as a wait (using `retry-after`), and never puts the key in an error message.
Usage is billed to your API account, not your Claude plan.

## Extension access (tokens and tasks)

The Chrome extension never uses your login. It uses a **token** made in Settings -> Extension tokens (shown once, only its SHA-256 hash is
stored, revocable). Its routes live under `/api/ext/*`, accept only `Authorization: Bearer <token>` (never a cookie), do not require
localhost (so they work once the app is online), and answer CORS only for Chrome extensions (`EXTENSION_ORIGINS` can limit it to yours).
`GET /api/ext/whoami` checks a token. Tokens need the `api_tokens` table: `drizzle/0005_add_api_tokens.sql` (apply with `npm run db:migrate`).

Each clip the extension must make is a row in `generation_tasks` (`src/tasks/`): queued -> opening -> uploading_refs -> submitting ->
generating -> downloading -> done. If the site needs a person (`needs_login`, `needs_captcha`, `needs_human`, `out_of_credits`) the task
waits for you and is resumed from the page; the extension never works around these. A failed task is tried 3 times, a task that stalls for
10 minutes goes back in the queue when the next one is claimed, and sending the clips twice never makes duplicates (`planTasks`).

## Making clips by hand (VidoGrid and similar sites)

Clips are made by hand on the video site: the Clips step shows, for each scene, the prompt to copy and the character pictures to attach.
Automating a site's web studio is not done here (VidoGrid's terms forbid it; see the site's own terms before ever changing that).
When the clips are ready, drop them in the upload box with **any file names**. Each is matched to a scene: by its name when the name says
which scene (`G3`, `scene03`, `04`), otherwise in the order the clips were made. You see a preview of every clip, change any match, and only
then do they upload, renamed for their scenes. A scene that already has a clip is replaced only if you choose it. The clip check then runs
(9:16 shape, audio, speech) and, when every scene has a clip, the reel is aligned.

## Wide (16:9) videos and clips with no original video

A script has an optional `format`: `9:16` (tall, the default) or `16:9` (wide, for YouTube and long stories). Choose it in "Write from the story"
or with a `format: 16:9` line in a script you write. It sets the shape asked for in the clip prompts and the aspect-ratio line shown for
your video site, the shape the clip check expects, the size of the preview (960x540) and the final video (1920x1080), the caption margins
and the player on the page. Older scripts and timelines have no format and build as 9:16, exactly as before.

When a reel has no original video (a script you wrote, or a story), `align` places the clips one after another in script order: each spoken
clip is trimmed to its words with a short lead-in and tail, and the captions sit on the words.

## Narrator

A script line spoken by `narrator` is a voice over the picture: no one on screen speaks it. Write `[narrator]` in a script you type, or tick
"Add a narrator" in "Write from the story". The clip prompt for a narrated scene describes only the scene ("No one speaks"), so make that
clip as picture and ambient sound.

On the reel page, "Narrator voice" lists the narrator's lines. **Make the voice** (job `narrate`) turns each into an mp3 with Microsoft's
edge-tts through `pipeline/tts.py` (free, no key, needs internet; Urdu is read from the Urdu script, never from Roman Urdu), and you can listen to
each line. A voice is made again only when its words or voice setting changed. Choose the voice under `"narrator"` in `characters.json`
(`voices.en` / `voices.ur` with `voice`, `rate` such as `-5%`, `pitch` such as `+0Hz`); the defaults are `en-US-AndrewNeural` and `ur-PK-AsadNeural`.

The voices must exist before the clips are aligned, so after the last clip is uploaded the reel waits for them, and align runs by itself once they are made.
A narrated scene lasts as long as its narration (with a short lead-in and pause). A longer clip is cut; a shorter one is slowed down, never below 0.7x,
and its last frame is held for the rest. The clip's own sound stays at 30%, or 10% if it has speech of its own (the report says
`clip_has_speech_under_narration`), and background music ducks under the narrator as it does under speech.

## Scene pictures (optional)

Before making the clips you can make one still picture per scene, by hand, with an image tool (for example the image models on your video
site). In the Clips step, "Scene pictures" lists every scene with a ready-made picture prompt, the character photo to attach, and a place for the
picture. The clip for that scene then starts from its picture: the clip card lists it first (`@image1`, "Start from @image1: keep its setting, look and
composition"), with the character photos after it, so every scene keeps the same look. Scenes without a picture work exactly as before.

- The picture prompt comes from the writer: story mode writes an `imagePrompt` for every scene. In a script you type, add an `image:` line under a speaker.
  A scene with none gets a prompt built from its action and character. The shape (tall or wide) is always stated, and no text or logos are asked for.
- Drop pictures with any file names, as with clips: a name like `G3.png` keeps its scene, the rest fill the empty scenes in the order they were made,
  and you check the previews and change any match before they upload. Only png, jpg and webp are accepted, each is checked to really be that
  kind of picture, a bad upload never replaces a good one, and a new picture replaces the old one for that scene.
- A narrated scene is scenery only: its picture prompt has no characters and its clip card says no one speaks.
- Pictures are kept in `projects/<slug>/scenes/` (`G1.png`, `G2.jpg`...). Remove one with its Remove button.

## Putting the app online (Vercel): step D1, the safe base

The app only answers requests for this machine unless you list more addresses, and the login lockout is kept in memory. Two settings change that,
and both are off by default, so a local app behaves exactly as before:

- `APP_ALLOWED_HOSTS=reels.example.com` (comma list, plain host names, no wildcards). Those addresses are answered like localhost, with the same
  same-origin checks against other websites. Other addresses, including Vercel preview addresses that are not listed, are refused.
- `THROTTLE_STORE=db` keeps wrong-password counts in the database (table `login_attempts`, migration `0006_add_login_attempts.sql`): five wrong
  passwords lock one visitor for five minutes, and a shared ceiling of 40 limits everyone together. Visitors are told apart by a hash of their address; the
  address itself is never stored. An app running on several short-lived servers needs this, because in-memory counts are not shared.

Every page and API answer now also carries `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` and
`Strict-Transport-Security` (browsers ignore the last on plain http). Session cookies were already `httpOnly`, `SameSite=Strict` and `Secure` on https.
Before the app is public, make sure a password already exists (first-time setup is open while none does).

## Putting the app online (Vercel): steps D2 to D6, files and uploads

On Vercel the web app has no durable disk, so it keeps reel files in the Blob store. Set `FILES_MODE=store` (with `STORAGE_DRIVER=blob`,
`BLOB_READ_WRITE_TOKEN`, `BLOB_ACCESS=private`). Left unset, everything works from `DATA_DIR` exactly as before.

- **Reading and writing:** transcripts, story outlines, narrator lists, scene pictures and the clip-site setting go through one file layer (`src/files`),
  which is either the local folder or the store. The Mac worker still uses its own folder and syncs with the store around each job.
- **Playing media:** `/api/files/...` checks the login, then sends the browser to a one-hour signed Blob link, so big videos and seeking never pass through a Vercel function.
- **Uploads:** a Vercel function accepts only 4.5 MB, so clips, the original video and scene pictures go from the browser straight to Blob
  (`POST /api/reels/<slug>/upload` with `start`, then `done`). The old upload routes answer 501 in store mode.
- **Deleting a reel** erases its files from the store (a folder cannot be moved to a trash there).
- **Worker:** run it on the Mac with `STORAGE_DRIVER=blob` and the same `DATABASE_URL`. Every reel job (analyze, scripts, story, narrator, clips, align, build) now pulls its folder first and pushes it after.
  `characters.json` and the clip-site setting are pulled for the jobs that read them.
- **First time:** run `npm run seed` on the Mac to send `characters.json`, `Characters/`, `music/` and `clip-site.json` to the store.
- **Not on Vercel:** Discover, My Studio and voice download need the Mac (`yt-dlp`, local folders); they are unavailable when `DATA_DIR` is unset.

Vercel settings to add: `DATABASE_URL`, `BLOB_READ_WRITE_TOKEN`, `STORAGE_DRIVER=blob`, `BLOB_ACCESS=private`, `FILES_MODE=store`,
`APP_ALLOWED_HOSTS=<your address>`, `THROTTLE_STORE=db`, and `NODE_ENV` is set by Vercel. Run migration `0006` on the database first.

## Running everything on your Mac, or in the cloud

`npm run local` starts the website and the worker together on this computer; `npm run local:shared` does the same with files in the shared file store.
Settings, **Where jobs run**, switches between your Mac, the cloud, or Auto. See [docs/WORKERS.md](docs/WORKERS.md).
