import { ZodError } from "zod";
import { HttpError } from "../lib/security";
import { bearerToken, corsHeaders, type TokenScope } from "./token";

export interface ExtToken {
  id: number;
  name: string;
  scopes: string[];
}

/** Look a token up. Returns its row, or null when it is unknown or revoked. */
export type Authenticate = (token: string) => Promise<ExtToken | null>;

const UNAUTHORIZED = "invalid or missing token. Pair the extension again";

/**
 * Build the wrapper for routes the Chrome extension calls. It differs from the page routes on purpose:
 * the only credential is `Authorization: Bearer <token>` (a cookie never counts, so a website cannot ride your login),
 * the request need not come from localhost (so it works once the app is online), and CORS answers only for extensions.
 */
export function makeExtHandler(authenticate: Authenticate) {
  return async function handleExt(
    req: Request,
    fn: (token: ExtToken) => Promise<Response>,
    opts: { scope: TokenScope; env?: Record<string, string | undefined> },
  ): Promise<Response> {
    const cors = corsHeaders(req.headers.get("origin"), opts.env ?? process.env);
    const finish = (res: Response): Response => {
      const headers = new Headers(res.headers);
      for (const [k, v] of Object.entries(cors)) headers.set(k, v);
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
    };
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    try {
      const token = bearerToken(req.headers.get("authorization"));
      const row = token ? await authenticate(token) : null; // a malformed token never reaches the database
      if (!row) throw new HttpError(401, UNAUTHORIZED);
      if (!row.scopes.includes(opts.scope)) throw new HttpError(403, "this token cannot do that");
      return finish(await fn(row));
    } catch (e) {
      if (e instanceof HttpError) return finish(Response.json({ error: e.message }, { status: e.status }));
      if (e instanceof ZodError) return finish(Response.json({ error: e.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") }, { status: 400 }));
      console.error("extension api error", e);
      return finish(Response.json({ error: "internal error" }, { status: 500 }));
    }
  };
}
