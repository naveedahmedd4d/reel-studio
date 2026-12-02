import { z } from "zod";
import { getDb } from "../../../../../db/client";
import { handle } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";
import { readApifySettings, testApifyToken } from "../../../../../settings/apify";
import { dbKeyValue } from "../../../../../settings/kv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ token: z.string().max(300).default("") });

/** Check a token with Apify (what is typed in the form, or the saved one when the field is blank). The token never comes back. */
export function POST(req: Request) {
  return handle(req, async () => {
    const { token } = body.parse(await req.json().catch(() => ({})));
    const use = token.trim() || (await readApifySettings(dbKeyValue(getDb().db), process.env)).token;
    if (!use) throw new HttpError(400, "Type an Apify token first (or save one).");
    const r = await testApifyToken(use);
    if (!r.ok) throw new HttpError(400, r.reason);
    return Response.json({ username: r.username, plan: r.plan });
  });
}
