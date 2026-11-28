import { endSession } from "../../../../auth/cookie";
import { handle } from "../../../../lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Log out of this browser. Safe to call when already logged out. */
export function POST(req: Request) {
  return handle(req, async () => {
    await endSession();
    return Response.json({ ok: true });
  }, { public: true });
}
