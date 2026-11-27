import { handleExt } from "../../../../lib/ext";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The extension's options page uses this to check the address and token. */
export function GET(req: Request) {
  return handleExt(req, async () => Response.json({ ok: true, app: "reel-studio" }));
}
