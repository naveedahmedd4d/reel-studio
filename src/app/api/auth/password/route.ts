import { z } from "zod";
import { assertNotLocked, recordFailure, recordSuccess } from "../../../../auth/attempts";
import { startSession } from "../../../../auth/cookie";
import { passwordProblem } from "../../../../auth/password";
import { checkPassword, replacePassword } from "../../../../auth/store";
import { getDb } from "../../../../db/client";
import { handle } from "../../../../lib/api";
import { HttpError } from "../../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ current: z.string().max(200), next: z.string().max(200), confirm: z.string().max(200) });

/** Change the password (needs to be logged in): `{ current, next, confirm }`. Every other browser is logged out. */
export function POST(req: Request) {
  return handle(req, async () => {
    await assertNotLocked(req);
    const { current, next, confirm } = body.parse(await req.json().catch(() => ({})));
    const { db } = getDb();
    const result = await checkPassword(db, current);
    if (!result?.ok) {
      await recordFailure(req);
      throw new HttpError(401, "The current password is wrong.");
    }
    await recordSuccess(req);
    const problem = passwordProblem(next);
    if (problem) throw new HttpError(400, problem);
    if (next !== confirm) throw new HttpError(400, "The two new passwords are not the same.");
    if (next === current) throw new HttpError(400, "The new password is the same as the current one.");
    await startSession(req, await replacePassword(db, next));
    return Response.json({ ok: true });
  });
}
