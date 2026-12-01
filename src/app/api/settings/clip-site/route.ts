import { files } from "../../../../files";
import { handle } from "../../../../lib/api";
import { loadClipSite, saveClipSite } from "../../../../lib/clip-site-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The website where clips are made by hand, and what to set on it. */
export function GET(req: Request) {
  return handle(req, async () => Response.json({ site: await loadClipSite(files()) }));
}

export function PUT(req: Request) {
  return handle(req, async () => Response.json({ site: await saveClipSite(files(), await req.json()) }));
}
