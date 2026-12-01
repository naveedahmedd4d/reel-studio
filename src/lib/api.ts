import { createWriteStream, mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ZodError } from "zod";
import { assertApiSession } from "../auth/guard";
import { HttpError, SLUG_RE, assertLocalRequest } from "./security";

export const dataDir = (): string => {
  const d = process.env.DATA_DIR;
  if (!d) throw new HttpError(500, "DATA_DIR is not configured");
  return d;
};

/**
 * Wrap a route: local-only check, then a valid login session (unless the route is `{ public: true }`, like login itself),
 * then turn errors into clean JSON responses.
 */
export async function handle(req: Request, fn: () => Promise<Response>, opts: { public?: boolean } = {}): Promise<Response> {
  try {
    assertLocalRequest(req.headers);
    if (!opts.public) await assertApiSession(req);
    return await fn();
  } catch (e) {
    if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
    if (e instanceof ZodError) return Response.json({ error: e.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") }, { status: 400 });
    console.error("api error", e);
    return Response.json({ error: "internal error" }, { status: 500 });
  }
}

export function slugParam(slug: string): string {
  if (!SLUG_RE.test(slug)) throw new HttpError(400, "invalid reel name");
  return slug;
}

/** Read a (small) request body into memory, refusing anything over `maxBytes`. Used for pictures; videos stream to disk or go straight to Blob. */
export async function readCapped(req: Request, maxBytes: number): Promise<Buffer> {
  if (!req.body) throw new HttpError(400, "empty upload");
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new HttpError(413, `file is larger than ${Math.round(maxBytes / 1e6)} MB`);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of Readable.fromWeb(req.body as never)) {
    size += (c as Buffer).length;
    if (size > maxBytes) throw new HttpError(413, `file is larger than ${Math.round(maxBytes / 1e6)} MB`);
    chunks.push(c as Buffer);
  }
  if (size === 0) throw new HttpError(400, "empty upload");
  return Buffer.concat(chunks);
}

/** Stream a request body to `dest` without buffering it, refusing anything over `maxBytes`. */
export async function saveStream(req: Request, dest: string, maxBytes: number): Promise<number> {
  if (!req.body) throw new HttpError(400, "empty upload");
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new HttpError(413, `file is larger than ${Math.round(maxBytes / 1e6)} MB`);
  mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.part`;
  let size = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      size += chunk.length;
      size > maxBytes ? cb(new HttpError(413, `file is larger than ${Math.round(maxBytes / 1e6)} MB`)) : cb(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(req.body as never), counter, createWriteStream(tmp));
    if (size === 0) throw new HttpError(400, "empty upload");
    renameSync(tmp, dest);
    return size;
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}
