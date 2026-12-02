import { z } from "zod";
import { getDb } from "../../../../db/client";
import { handle } from "../../../../lib/api";
import { HttpError } from "../../../../lib/security";
import { clearGatewayKey, readGatewaySettings, saveGatewaySettings } from "../../../../settings/gateway";
import { dbKeyValue } from "../../../../settings/kv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ url: z.string().max(500), key: z.string().max(300).default(""), enabled: z.boolean() });

/** What is saved, without the key: only whether there is one and its last four characters. */
export function GET(req: Request) {
  return handle(req, async () => {
    const { key: _key, ...safe } = await readGatewaySettings(dbKeyValue(getDb().db), process.env);
    return Response.json(safe);
  });
}

export function PUT(req: Request) {
  return handle(req, async () => {
    const input = body.parse(await req.json());
    const kv = dbKeyValue(getDb().db);
    try {
      await saveGatewaySettings(kv, process.env, input);
    } catch (e) {
      throw new HttpError(400, e instanceof Error ? e.message : "could not save");
    }
    const { key: _key, ...safe } = await readGatewaySettings(kv, process.env);
    return Response.json(safe);
  });
}

/** Remove the saved key (the address and switch stay). */
export function DELETE(req: Request) {
  return handle(req, async () => {
    const kv = dbKeyValue(getDb().db);
    await clearGatewayKey(kv);
    const { key: _key, ...safe } = await readGatewaySettings(kv, process.env);
    return Response.json(safe);
  });
}
