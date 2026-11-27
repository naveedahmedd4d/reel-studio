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
Not yet: Whisper language detection, `align`, clips ingest, build job, UI actions (upload, run jobs), discovery, browser extension.
Known limit: `analyze` finds speech by silence, so a source with continuous music finds few beats. Whisper timestamps will fix that.
