import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hasValidSession } from "./guard";
import { COOKIE } from "./session";

async function cookieHeader(): Promise<string> {
  const token = (await cookies()).get(COOKIE)?.value;
  return token ? `${COOKIE}=${encodeURIComponent(token)}` : "";
}

/** True when the visitor is logged in. Safe for public pages (landing, header). */
export async function isLoggedIn(): Promise<boolean> {
  return hasValidSession(await cookieHeader());
}

/**
 * Call this at the top of every page that shows app data. A layout is not enough: layouts do not run again
 * when you move between pages, so each page checks for itself. Sends visitors to /login, then back to `path`.
 */
export async function requireSession(path: string): Promise<void> {
  if (!(await isLoggedIn())) redirect(`/login?next=${encodeURIComponent(path)}`);
}
