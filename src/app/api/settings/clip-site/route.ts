import { dataDir, handle } from "../../../../lib/api";
import { loadClipSite, saveClipSite } from "../../../../lib/clip-site-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The website where clips are made by hand, and what to set on it. */
export function GET(req: Request) {
  return handle(req, async () => Response.json({ site: loadClipSite(dataDir()) }));
}

export function PUT(req: Request) {
  return handle(req, async () => Response.json({ site: saveClipSite(dataDir(), await req.json()) }));
}
