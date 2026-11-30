import { z } from "zod";
import { getDb } from "../../../../db/client";
import { createApiToken, listApiTokens } from "../../../../ext/store";
import { handle } from "../../../../lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ name: z.string().trim().min(1, "give the token a name").max(60) });

/** The extension tokens (never the tokens themselves). */
export function GET(req: Request) {
  return handle(req, async () => Response.json({ tokens: await listApiTokens(getDb().db) }));
}

/** Make a token. The response is the only time it is ever shown. */
export function POST(req: Request) {
  return handle(req, async () => {
    const { name } = body.parse(await req.json());
    const made = await createApiToken(getDb().db, name);
    return Response.json(made, { status: 201, headers: { "Cache-Control": "no-store" } });
  });
}
