import { createHash, randomBytes } from "node:crypto";

export const TOKEN_PREFIX = "rsx_";
/** What a token may do. Only "extension" exists today: take generation tasks and report results. */
export const TOKEN_SCOPES = ["extension"] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];

const BODY = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url
const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/; // Chrome extension ids use the letters a to p

export const hashToken = (token: string): string => createHash("sha256").update(token).digest("hex");

/**
 * A new random token. Only the hash is ever stored (the token is high-entropy, so a plain SHA-256 is enough); `prefix`
 * is the first few characters, shown in the token list so you can tell tokens apart.
 */
export function newToken(): { token: string; hash: string; prefix: string } {
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token), prefix: `${token.slice(0, 8)}…` };
}

export const looksLikeToken = (s: string): boolean => s.startsWith(TOKEN_PREFIX) && BODY.test(s.slice(TOKEN_PREFIX.length));

/** The token from `Authorization: Bearer <token>`, or null when the header is missing or not in that exact form. */
export function bearerToken(header: string | null): string | null {
  const m = /^Bearer (\S+)$/i.exec(header ?? "");
  return m && looksLikeToken(m[1]!) ? m[1]! : null;
}

type Env = Record<string, string | undefined>;

/**
 * The calling origin when a Chrome extension may talk to this app from it, else null. Any extension id passes by default
 * (the token is what protects the API); set EXTENSION_ORIGINS to a comma list to allow only your own extension.
 */
export function allowedOrigin(origin: string | null, env: Env): string | null {
  if (!origin || !EXTENSION_ORIGIN.test(origin)) return null;
  const only = (env.EXTENSION_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean);
  return only.length === 0 || only.includes(origin) ? origin : null;
}

/** CORS headers for an extension request. No cookies are allowed; the bearer token is the only credential. */
export function corsHeaders(origin: string | null, env: Env): Record<string, string> {
  const allowed = allowedOrigin(origin, env);
  return allowed
    ? {
        "Access-Control-Allow-Origin": allowed,
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
        "Access-Control-Max-Age": "600",
        Vary: "Origin",
      }
    : { Vary: "Origin" };
}
