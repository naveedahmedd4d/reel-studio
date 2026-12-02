# Running the writing steps through your Claude LLM gateway

[claude-llm](https://github.com/naveedahmedd4d/claude-llm) is your gateway in front of a Claude routine. Reel Studio's `gateway` backend sends it each
writing task (story outline, story script, script) and **polls** the job until the routine has answered. No webhook is needed here: the worker is the
one waiting, so it can simply ask. (The gateway can still send a signed webhook to other clients.)

```
worker --POST /api/v1/run/<endpoint> (ck_live_...)--> gateway --fire--> routine
worker <--GET /api/v1/run/<endpoint>/<job_id>  (every 5 s)-- gateway <--callback-- routine
```

## Set it up (Settings page)

1. In the gateway admin, create an **API key** for Reel Studio and copy the key (`ck_live_...`, shown once) and its own **endpoint** URL.
2. Once, set `SETTINGS_ENCRYPTION_KEY` (any random text of 32 or more characters) in the environment of the app **and** the worker. The saved key is stored encrypted with it,
   so it is useless to anyone who only has the database. Apply migration `drizzle/0007_add_app_settings.sql`.
3. Open **Settings, Claude LLM gateway**. Paste the endpoint and key, tick **Use the gateway first when writing stories and scripts**, and press **Save**.
4. Press **Test connection**. It starts a tiny job (reply "ok") through your gateway and waits for your routine to answer, showing each step. A rejected key, a paused routine
   or a routine that never answers each get their own message.

The worker reads these settings before every job, so a change applies from the next job with no restart. The key never comes back to the browser: the page shows only its last four characters.

Alternatively set `GATEWAY_URL` and `GATEWAY_KEY` in the environment: they win over the saved values. `LLM_BACKENDS` still overrides the order for every task.
Only the writing steps (`write_script`, `write_story`, `extract_story`) use the gateway; small tasks like transliteration keep their usual backend so they do not use up routine runs.

The routine's saved prompt is the one from the gateway's README. Reel Studio sends `context = { system?, prompt }` and its own `instructions`
(do the task with no tools and answer as `{"text": "<answer>"}`), so the routine does not need to know about reels.

## Things to know

- **Rate limit:** the key's per-minute limit applies. A 429 makes the job wait about a minute and retry. Routines allow 30 fires per hour each.
- **Start once:** every task is sent with its own idempotency key and is never started twice. If the routine never answers, the job fails with the gateway's
  job id after `GATEWAY_TIMEOUT_MIN` (default 30, the gateway's own limit) so you can open it on the gateway's Jobs page.
- **Size:** a task can be at most 200,000 characters (the gateway accepts 256 KB). Longer stories fail with a clear message.
- **No pictures:** the routine cannot see local images, so tasks that need pictures use another backend.
- **Address rules:** the endpoint must be `https://`, a public host name (no IP address, `localhost` or private name), and end with `/api/v1/run` or `/api/v1/run/<endpoint-uuid>`.
- **Safety:** a routine is a full Claude Code session and story text comes from videos you do not control. Keep the routine's network limited and its connectors off,
  as the gateway README suggests. The key can only start jobs on its own routine.
