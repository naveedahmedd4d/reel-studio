import { handleExt } from "../../../../ext/handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const run = (req: Request) => handleExt(req, async (token) => Response.json({ app: "reel-studio", token: { id: token.id, name: token.name, scopes: token.scopes } }), { scope: "extension" });

/** The extension calls this to check its token and show which pairing it is using. */
export const GET = run;
/** Browsers send this first for a cross-origin request from an extension; the wrapper answers it. */
export const OPTIONS = run;
