import { z } from "zod";
import { getDb } from "../../../../db/client";
import { handle } from "../../../../lib/api";
import { HttpError } from "../../../../lib/security";
import { dbKeyValue } from "../../../../settings/kv";
import { macWorkerOnline } from "../../../../worker/cloud-guard";
import { WORKER_MODES, readWorkerMode, saveWorkerMode } from "../../../../worker/mode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function status() {
  const { db } = getDb();
  const { mode, cloudReady } = await readWorkerMode(dbKeyValue(db), process.env);
  return { mode, cloudReady, macOnline: await macWorkerOnline(db) };
}

export function GET(req: Request) {
  return handle(req, async () => Response.json(await status()));
}

const body = z.object({ mode: z.enum(WORKER_MODES as unknown as [string, ...string[]]) });

/** Choose where jobs run: auto, cloud or local (your Mac). */
export function PUT(req: Request) {
  return handle(req, async () => {
    const { mode } = body.parse(await req.json());
    const { cloudReady } = await readWorkerMode(dbKeyValue(getDb().db), process.env);
    if (!cloudReady && mode !== "local") throw new HttpError(400, "The cloud worker is not set up on this server (CLOUD_WORKER_REPO and CLOUD_WORKER_TOKEN), so only the Mac worker can be used.");
    await saveWorkerMode(dbKeyValue(getDb().db), mode as "auto" | "cloud" | "local");
    return Response.json(await status());
  });
}
