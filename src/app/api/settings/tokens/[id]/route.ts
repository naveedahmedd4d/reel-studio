import { getDb } from "../../../../../db/client";
import { revokeApiToken } from "../../../../../ext/store";
import { handle } from "../../../../../lib/api";
import { HttpError } from "../../../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Revoke a token. The extension using it stops working at once. */
export function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(req, async () => {
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id) || id < 1) throw new HttpError(400, "invalid token id");
    if (!(await revokeApiToken(getDb().db, id))) throw new HttpError(404, "token not found or already revoked");
    return Response.json({ ok: true });
  });
}
