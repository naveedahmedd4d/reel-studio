import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getDb } from "../../../../../db/client";
import { handle } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";
import { GATEWAY_INSTRUCTIONS } from "../../../../../llm/gateway";
import { GatewayError, checkGatewayUrl, getGatewayJob, startGatewayJob, textOf } from "../../../../../llm/gateway-client";
import { readGatewaySettings } from "../../../../../settings/gateway";
import { dbKeyValue } from "../../../../../settings/kv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.discriminatedUnion("step", [
  z.object({ step: z.literal("start"), url: z.string().max(500).default(""), key: z.string().max(300).default("") }),
  z.object({ step: z.literal("check"), url: z.string().max(500).default(""), key: z.string().max(300).default(""), jobId: z.string().min(1).max(200) }),
]);

/**
 * Try the gateway with what is typed in the form (or what is saved, for a blank field). Two steps, because a routine can take a
 * while and a web request cannot wait: `start` fires a tiny job, `check` asks how it is going. The key never comes back to the browser.
 */
export function POST(req: Request) {
  return handle(req, async () => {
    const input = body.parse(await req.json());
    const saved = await readGatewaySettings(dbKeyValue(getDb().db), process.env);
    const url = checkGatewayUrl(input.url.trim() || saved.url);
    if (!url.ok) throw new HttpError(400, `The address is not accepted: ${url.reason}.`);
    const key = input.key.trim() || saved.key || "";
    if (!key) throw new HttpError(400, "Type the gateway key first (or save one).");
    const cfg = { url: url.url, key };
    try {
      if (input.step === "start") {
        const { jobId } = await startGatewayJob(cfg, {
          context: { prompt: "This is a connection test from Reel Studio. Reply with the single word: ok" },
          instructions: GATEWAY_INSTRUCTIONS,
          idempotency_key: randomUUID(),
        });
        return Response.json({ jobId });
      }
      const job = await getGatewayJob(cfg, input.jobId);
      if (job.status === "DONE") return Response.json({ status: "DONE", reply: textOf(job.result).slice(0, 500) });
      if (job.status === "FAILED") return Response.json({ status: "FAILED", error: job.error });
      return Response.json({ status: job.status });
    } catch (e) {
      if (e instanceof GatewayError) throw new HttpError(e.httpStatus === 401 ? 400 : 502, e.message);
      throw new HttpError(502, "could not reach the gateway. Check the address and your connection.");
    }
  });
}
