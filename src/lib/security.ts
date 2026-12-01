import path from "node:path";

/** An error that becomes an HTTP response. */
export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;

export function slugify(title: string): string {
  const s = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/g, "");
  return s || "reel";
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * Addresses besides this machine that the app may answer, from APP_ALLOWED_HOSTS (comma list such as "reels.example.com").
 * Plain host names only, optionally with a port: wildcards, paths and schemes are dropped. Empty means this machine only.
 */
export function allowedHosts(env: Record<string, string | undefined> = process.env): string[] {
  return (env.APP_ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter((h) => /^[a-z0-9.-]+(:\d{1,5})?$/.test(h));
}

function isAllowedHost(host: string, env: Record<string, string | undefined>): boolean {
  if (LOCAL_HOST.test(host)) return true;
  const h = host.toLowerCase();
  const list = allowedHosts(env);
  return list.includes(h) || list.includes(h.replace(/:\d+$/, ""));
}

/**
 * The app only answers requests that come from its own pages: the Host must be this machine or an address you listed in
 * APP_ALLOWED_HOSTS (blocks DNS rebinding) and a browser must say the request is same-origin (blocks other websites).
 */
export function assertLocalRequest(headers: Headers, env: Record<string, string | undefined> = process.env): void {
  const host = headers.get("host") ?? "";
  if (!isAllowedHost(host, env)) throw new HttpError(403, "requests must use an address this app allows");
  const site = headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") throw new HttpError(403, "cross-site request refused");
  const origin = headers.get("origin");
  if (origin) {
    let h = "";
    try { h = new URL(origin).host; } catch { /* fall through */ }
    if (!isAllowedHost(h, env)) throw new HttpError(403, "foreign origin refused");
  }
}

/** Resolve `key` (relative) under `base`, refusing absolute paths and `..`. */
export function safeResolve(base: string, key: string): string {
  if (!key || path.isAbsolute(key) || key.split(/[\\/]/).includes("..")) throw new HttpError(400, "invalid path");
  const abs = path.resolve(base, key);
  if (!abs.startsWith(path.resolve(base) + path.sep)) throw new HttpError(400, "invalid path");
  return abs;
}

const UPLOAD_EXT = /\.(mp4|mov|m4v|webm|mkv)$/i;

/** Keep only the file name, replace odd characters, and allow video types only. */
export function safeFileName(name: string): string {
  const base = path.basename(name.replace(/\\/g, "/")).replace(/[^A-Za-z0-9._ ()-]/g, "_").slice(0, 120);
  if (!UPLOAD_EXT.test(base)) throw new HttpError(400, "only video files (mp4, mov, m4v, webm, mkv) are accepted");
  return base;
}

const SERVABLE = [
  /^projects\/[a-z0-9-]+\/renders\/[^/]+\.(mp4|srt)$/,
  /^projects\/[a-z0-9-]+\/clips\/[^/]+\.(mp4|mov|m4v|webm)$/,
  /^projects\/[a-z0-9-]+\/analysis\/contact\.jpg$/,
  /^projects\/[a-z0-9-]+\/voice\/[A-Za-z0-9_-]+\.mp3$/, // narrator voices
  /^projects\/[a-z0-9-]+\/scenes\/G\d+\.(jpg|jpeg|png|webp)$/, // scene pictures
  /^out\/[^/]+\.mp4$/,
  /^audio\/[A-Za-z0-9_-]+\.(mp3|m4a|txt)$/,
  /^Characters\/[^/]+\.(jpg|jpeg|png)$/,
];

/** Only media the UI shows is ever served; never transcripts, JSON or env files. */
export const isServable = (key: string): boolean => !key.split("/").includes("..") && SERVABLE.some((r) => r.test(key));

/** HTTP Range header -> byte span. null: no range. "invalid": not satisfiable. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | null | "invalid" {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return "invalid";
  let start: number;
  let end: number;
  if (m[1] === "") {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  return start > end || start >= size ? "invalid" : { start, end };
}
