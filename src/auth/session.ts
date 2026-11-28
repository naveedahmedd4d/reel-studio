import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const COOKIE = "reel_session";
export const SESSION_DAYS = 14;
const DAY_MS = 86_400_000;

/** A new random signing secret. Replacing it signs every existing session out. */
export const newSecret = (): string => randomBytes(32).toString("hex");

const mac = (secret: string, body: string): string => createHmac("sha256", secret).update(body).digest("hex");

/** `v1.<expiry ms>.<signature>`: it carries nothing but an expiry, and cannot be forged without the secret. */
export function signSession(secret: string, now = Date.now(), days = SESSION_DAYS): string {
  const body = `v1.${now + days * DAY_MS}`;
  return `${body}.${mac(secret, body)}`;
}

/** True for an unexpired token signed with this secret. Anything else (empty, tampered, old, wrong secret) is false. */
export function verifySession(secret: string, token: string | null | undefined, now = Date.now()): boolean {
  if (!secret || !token) return false;
  const [version, exp, sig] = token.split(".");
  if (version !== "v1" || !exp || !sig || !/^\d{1,15}$/.test(exp)) return false;
  if (Number(exp) <= now) return false;
  const want = Buffer.from(mac(secret, `v1.${exp}`), "hex");
  const got = Buffer.from(sig, "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

/** The value of one cookie from a `Cookie` request header. */
export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

/** Cookie settings: not readable by scripts, never sent from other sites, `Secure` whenever the page is on https. */
export const cookieOptions = (secure: boolean) =>
  ({ httpOnly: true, sameSite: "strict" as const, secure, path: "/", maxAge: SESSION_DAYS * 86_400 });

/**
 * Where to go after logging in. Only a path inside this app is accepted: anything that could leave the site
 * (`//evil.com`, `https://...`, backslashes) or loop back to login or an API route falls back to `fallback`.
 */
export function safeNext(next: string | null | undefined, fallback = "/reels"): string {
  if (!next || next.length > 200 || !/^\/(?![/\\])[\w\-./?=&%[\]]*$/.test(next)) return fallback;
  if (next === "/login" || next.startsWith("/login?") || next.startsWith("/api/")) return fallback;
  return next;
}
