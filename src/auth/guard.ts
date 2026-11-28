import { getDb } from "../db/client";
import { HttpError } from "../lib/security";
import { getSessionSecret } from "./store";
import { COOKIE, readCookie, verifySession } from "./session";

/** Is this `Cookie` header a valid, unexpired session? (False when no password exists yet.) */
export async function hasValidSession(cookieHeader: string | null): Promise<boolean> {
  const token = readCookie(cookieHeader, COOKIE);
  if (!token) return false;
  const secret = await getSessionSecret(getDb().db);
  return !!secret && verifySession(secret, token);
}

/** For API routes: throws a 401 unless the request carries a valid session. */
export async function assertApiSession(req: Request): Promise<void> {
  if (!(await hasValidSession(req.headers.get("cookie")))) throw new HttpError(401, "Please log in first.");
}
