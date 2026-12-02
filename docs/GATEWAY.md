# Running the writing steps through your Claude LLM gateway

[claude-llm](https://github.com/naveedahmedd4d/claude-llm) is your gateway in front of a Claude routine. Reel Studio's `gateway` backend sends it each
writing task (story outline, story script, script) and **polls** the job until the routine has answered. No webhook is needed here: the worker is the
one waiting, so it can simply ask. (The gateway can still send a signed webhook to other clients.)

```
worker --POST /api/v1/run/<endpoint> (ck_live_...)--> gateway --fire--> routine
worker <--GET /api/v1/run/<endpoint>/<job_id>  (every 5 s)-- gateway <--callback-- routine
```

## Set it up

1. In the gateway admin, make sure a routine is registered and create an **API key** for Reel Studio. Copy the key (`ck_live_...`, shown once) and the key's own **endpoint** URL.
2. Put these in `.env.local` on the machine that runs the worker (not on Vercel, the worker is the only caller):
   ```
   GATEWAY_URL=https://claude-llm.vercel.app/api/v1/run/<endpoint-uuid>
   GATEWAY_KEY=ck_live_...
   LLM_BACKENDS=gateway          # or gateway,claude-cli to fall back
   ```
3. The routine's saved prompt is the one from the gateway's README. Reel Studio sends `context = { system?, prompt }` and its own `instructions`
   (do the task with no tools and answer as `{"text": "<answer>"}`), so the routine does not need to know about reels.

## Things to know

- **Rate limit:** the key's per-minute limit applies. A 429 makes the job wait about a minute and retry. Routines allow 30 fires per hour each.
- **Start once:** every task is sent with its own idempotency key and is never started twice. If the routine never answers, the job fails with the gateway's
  job id after `GATEWAY_TIMEOUT_MIN` (default 30, the gateway's own limit) so you can open it on the gateway's Jobs page.
- **Size:** a task can be at most 200,000 characters (the gateway accepts 256 KB). Longer stories fail with a clear message.
- **No pictures:** the routine cannot see local images, so tasks that need pictures use another backend.
- **Safety:** a routine is a full Claude Code session and story text comes from videos you do not control. Keep the routine's network limited and its connectors off,
  as the gateway README suggests. The key can only start jobs on its own routine.
