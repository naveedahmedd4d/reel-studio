import { z } from "zod";
import { assertNotLocked, recordFailure, recordSuccess } from "../../../../auth/attempts";
import { startSession } from "../../../../auth/cookie";
import { safeNext } from "../../../../auth/session";
import { checkPassword } from "../../../../auth/store";
import { getDb } from "../../../../db/client";
import { handle } from "../../../../lib/api";
import { HttpError } from "../../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ password: z.string().max(200), next: z.string().max(300).optional() });

/** Log in: `{ password, next? }`. Wrong passwords are counted, and five in a row lock logins for a few minutes. */
export function POST(req: Request) {
  return handle(req, async () => {
    await assertNotLocked(req);
    const { password, next } = body.parse(await req.json().catch(() => ({})));
    const result = await checkPassword(getDb().db, password);
    if (!result) throw new HttpError(409, "No password has been created yet. Create one first.");
    if (!result.ok) {
      await recordFailure(req);
      throw new HttpError(401, "Wrong password.");
    }
    await recordSuccess(req);
    await startSession(req, result.secret);
    return Response.json({ ok: true, next: safeNext(next) });
  }, { public: true });
}
