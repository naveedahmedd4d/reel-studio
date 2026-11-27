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
