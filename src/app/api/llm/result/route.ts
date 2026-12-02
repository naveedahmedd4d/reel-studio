import { z } from "zod";
import { getDb } from "../../../../db/client";
import { handle } from "../../../../lib/api";
import { HttpError } from "../../../../lib/security";
import { verifyCallbackToken } from "../../../../llm/routine-protocol";
import { MAX_RESULT_CHARS, saveResult } from "../../../../llm/result-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  id: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  token: z.string().min(1).max(200),
  text: z.string().min(1).max(MAX_RESULT_CHARS),
});

/**
 * Where a Claude routine posts its answer. No login: the routine is not a person. Instead the request must carry the token
 * made for this one id from ROUTINE_CALLBACK_SECRET, and the first answer for an id is the one kept.
 */
export function POST(req: Request) {
  return handle(req, async () => {
    const secret = (process.env.ROUTINE_CALLBACK_SECRET ?? "").trim();
    if (!secret) throw new HttpError(404, "not found");
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new HttpError(400, "send { id, token, text }");
    const { id, token, text } = parsed.data;
    if (!verifyCallbackToken(secret, id, token)) throw new HttpError(401, "invalid token");
    const stored = await saveResult(getDb().db, id, text);
    return Response.json({ ok: true, stored }, { status: stored ? 201 : 200 });
  }, { public: true });
}
