import { parseRange } from "../lib/security";
import type { Files } from ".";

const TYPES: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", srt: "text/plain; charset=utf-8", mp3: "audio/mpeg", m4a: "audio/mp4", txt: "text/plain; charset=utf-8" };
export const typeOfKey = (key: string): string => TYPES[key.split(".").pop()!.toLowerCase()] ?? "application/octet-stream";

export const SIGNED_LINK_TTL_SEC = 3600;

/**
 * Serve a file kept in the object store. With Vercel Blob the browser is sent to a short-lived signed link (it handles
 * seeking and big videos, and the response never passes through a Vercel function). Without signed links (a folder
 * store) the bytes are returned here, with byte ranges.
 */
export async function serveStoreFile(files: Files, key: string, rangeHeader: string | null, download: boolean): Promise<Response> {
  if (!(await files.exists(key))) return Response.json({ error: "not found" }, { status: 404 });
  const link = await files.signedUrl(key, "get", SIGNED_LINK_TTL_SEC);
  if (link) return new Response(null, { status: 302, headers: { Location: link, "Cache-Control": "no-store" } });

  const data = await files.readBytes(key);
  if (!data) return Response.json({ error: "not found" }, { status: 404 });
  const size = data.length;
  const base: Record<string, string> = { "Content-Type": typeOfKey(key), "Accept-Ranges": "bytes", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  const range = parseRange(rangeHeader, size);
  if (range === "invalid") return new Response(null, { status: 416, headers: { ...base, "Content-Range": `bytes */${size}` } });
  const [start, end, status] = range ? [range.start, range.end, 206] : [0, size - 1, 200];
  const headers: Record<string, string> = { ...base, "Content-Length": String(end - start + 1) };
  if (range) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
  if (download) headers["Content-Disposition"] = `attachment; filename="${key.split("/").pop()}"`;
  return new Response(new Uint8Array(data.subarray(start, end + 1)), { status, headers });
}
