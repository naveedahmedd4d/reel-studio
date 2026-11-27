import { readFileSync, statSync } from "node:fs";
import { dataDir } from "../../../../lib/api";
import { handleExt } from "../../../../lib/ext";
import { HttpError, safeResolve } from "../../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };

/** Reference images for a task (character pictures only). */
export function GET(req: Request) {
  return handleExt(req, async () => {
    const key = new URL(req.url).searchParams.get("key") ?? "";
    if (!/^Characters\/[^/]+\.(jpg|jpeg|png)$/i.test(key)) throw new HttpError(404, "not found");
    const abs = safeResolve(dataDir(), key);
    try { statSync(abs); } catch { throw new HttpError(404, "not found"); }
    return new Response(readFileSync(abs), { headers: { "Content-Type": TYPES[key.split(".").pop()!.toLowerCase()] ?? "application/octet-stream", "Cache-Control": "no-store" } });
  });
}
