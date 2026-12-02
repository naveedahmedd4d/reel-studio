import { z } from "zod";
import { getDb } from "../../../db/client";
import { handle } from "../../../lib/api";
import { getApifyToken, refreshLlmRuntime } from "../../../llm/runtime";
import { FREE_MONTHLY_CREDIT_USD, PLATFORMS, estimate, loadSettings, parseSettingsInput, saveSettings } from "../../../viral/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Both platforms' Auto settings, what they would cost, and whether an Apify token is set (never the token itself). */
export function GET(req: Request) {
  return handle(req, async () => {
    await refreshLlmRuntime(getDb().db); // picks up a token saved in Settings
    const settings = (await loadSettings(getDb().db)).map((s) => ({ ...s, estimate: estimate(s.platform, s.hashtags.length, s.perHashtag) }));
    return Response.json({ settings, tokenSet: !!getApifyToken(), freeCreditUsd: FREE_MONTHLY_CREDIT_USD });
  });
}

const body = z.object({ platform: z.enum(PLATFORMS as unknown as [string, ...string[]]) }).passthrough();

/** Save one platform's settings: `{ platform, enabled, hashtags: "pakistan, lahore", perHashtag: 10, runHour: 9 }`. */
export function PUT(req: Request) {
  return handle(req, async () => {
    const raw = await req.json().catch(() => ({}));
    const { platform } = body.parse(raw);
    const input = parseSettingsInput(raw);
    await saveSettings(getDb().db, platform as "tiktok" | "instagram", input);
    return Response.json({ ok: true });
  });
}
