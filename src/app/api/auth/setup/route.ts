import { z } from "zod";
import { startSession } from "../../../../auth/cookie";
import { passwordProblem } from "../../../../auth/password";
import { createPassword } from "../../../../auth/store";
import { getDb } from "../../../../db/client";
import { handle } from "../../../../lib/api";
import { HttpError } from "../../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ password: z.string().max(200), confirm: z.string().max(200) });

/** First-time setup: `{ password, confirm }`. Works only while no password exists, then logs you in. */
export function POST(req: Request) {
  return handle(req, async () => {
    const { password, confirm } = body.parse(await req.json().catch(() => ({})));
    const problem = passwordProblem(password);
    if (problem) throw new HttpError(400, problem);
    if (password !== confirm) throw new HttpError(400, "The two passwords are not the same.");
    const secret = await createPassword(getDb().db, password);
    if (!secret) throw new HttpError(409, "A password already exists. Log in instead.");
    await startSession(req, secret);
    return Response.json({ ok: true }, { status: 201 });
  }, { public: true });
}
