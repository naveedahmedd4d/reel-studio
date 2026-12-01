import { createReadStream, statSync } from "node:fs";
import { Readable } from "node:stream";
import { files } from "../../../../files";
import { serveStoreFile } from "../../../../files/serve";
import { dataDir, handle } from "../../../../lib/api";
import { HttpError, isServable, parseRange, safeResolve } from "../../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", srt: "text/plain; charset=utf-8", mp3: "audio/mpeg", m4a: "audio/mp4", txt: "text/plain; charset=utf-8" };

/** Serve media from DATA_DIR with byte ranges, so the player can seek. Only whitelisted media paths. */
export function GET(req: Request, ctx: { params: Promise<{ key: string[] }> }) {
  return handle(req, async () => {
    const key = (await ctx.params).key.map(decodeURIComponent).join("/");
    if (!isServable(key)) throw new HttpError(404, "not found");
    if (files().mode === "store") return serveStoreFile(files(), key, req.headers.get("range"), new URL(req.url).searchParams.get("download") === "1");
    const abs = safeResolve(dataDir(), key);
    let size: number;
    try { size = statSync(abs).size; } catch { throw new HttpError(404, "not found"); }
    const type = TYPES[key.split(".").pop()!.toLowerCase()] ?? "application/octet-stream";
    const range = parseRange(req.headers.get("range"), size);
    const base = { "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
    if (range === "invalid") return new Response(null, { status: 416, headers: { ...base, "Content-Range": `bytes */${size}` } });
    const [start, end, status] = range ? [range.start, range.end, 206] : [0, size - 1, 200];
    const headers: Record<string, string> = { ...base, "Content-Length": String(end - start + 1) };
    if (range) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    if (new URL(req.url).searchParams.get("download") === "1") headers["Content-Disposition"] = `attachment; filename="${key.split("/").pop()}"`;
    return new Response(Readable.toWeb(createReadStream(abs, { start, end })) as ReadableStream, { status, headers });
  });
}
