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
| `npm run dev` | Start the UI at http://127.0.0.1:3000 (reel list, reel detail, worker status) |
| `npm test` | Unit tests (schemas, job logic, llm, analyze, script prompt) |
| `npm run db:migrate` | Apply migrations to Neon |
| `npm run backfill` | Import existing reelgen projects into Neon (idempotent) |
| `npm run worker` | Start the local worker (polls the Neon job queue) |
| `npm run worker:smoke` | Queue behaviour against the real database |
| `npm run llm:smoke` | One tiny real call through the Claude CLI |
| `npm run pipeline:smoke` | analyze, then write_script, on a temporary reel (one real CLI call) |

## Status

Done: step 0 gate, step 1 schemas/tables/backfill, step 2 job queue and worker, step 3 `llm()` with Claude CLI,
`analyze` (silence-based beats and contact sheet), `write_script` (blueprint-only prompt, copy check),
and a first UI (reel list and reel detail, read-only).
`analyze` now uses Whisper for speech timings and language.
Not yet: `align`, clips ingest, build job, UI actions (upload, run jobs), discovery, browser extension.
Known limits: without Whisper, `analyze` falls back to silence detection, which finds few beats under continuous music. Whisper `small` makes spelling mistakes in Urdu, so the transcript should be reviewed (editing UI not built yet).
