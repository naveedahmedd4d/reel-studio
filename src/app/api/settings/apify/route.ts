import { z } from "zod";
import { getDb } from "../../../../db/client";
import { handle } from "../../../../lib/api";
import { HttpError } from "../../../../lib/security";
import { clearApifyToken, readApifySettings, saveApifyToken } from "../../../../settings/apify";
import { dbKeyValue } from "../../../../settings/kv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ token: z.string().max(300) });

/** Whether a token is set and where it comes from. Only its last four characters are ever shown, never the token. */
async function status() {
  const { token: _token, ...safe } = await readApifySettings(dbKeyValue(getDb().db), process.env);
  return safe;
}

export function GET(req: Request) {
  return handle(req, async () => Response.json(await status()));
}

export function PUT(req: Request) {
  return handle(req, async () => {
    const { token } = body.parse(await req.json());
    try {
      await saveApifyToken(dbKeyValue(getDb().db), process.env, token);
    } catch (e) {
      throw new HttpError(400, e instanceof Error ? e.message : "could not save");
    }
    return Response.json(await status());
  });
}

export function DELETE(req: Request) {
  return handle(req, async () => {
    await clearApifyToken(dbKeyValue(getDb().db));
    return Response.json(await status());
  });
}
