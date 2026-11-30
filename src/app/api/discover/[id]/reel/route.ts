import { handle } from "../../../../../lib/api";
import { queueVoiceJob } from "../../../../../voice/queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(req, async () => queueVoiceJob("voice_reel", (await ctx.params).id));
}
