import { cookies } from "next/headers";
import { COOKIE, cookieOptions, signSession } from "./session";

const isHttps = (req: Request): boolean => new URL(req.url).protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";

/** Log the browser in: set the signed session cookie. */
export async function startSession(req: Request, secret: string): Promise<void> {
  (await cookies()).set(COOKIE, signSession(secret), cookieOptions(isHttps(req)));
}

/** Log the browser out: remove the cookie. */
export async function endSession(): Promise<void> {
  (await cookies()).delete(COOKIE);
}
