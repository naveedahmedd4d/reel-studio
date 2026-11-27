import { HttpError } from "./security";
import { checkToken } from "../gen/logic";
import { ZodError } from "zod";

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * The Chrome extension is not a page of this app, so it cannot use the same-origin rule.
 * It must send the secret token from .env.local (EXT_TOKEN), come from a chrome-extension origin (or none), and use a local Host.
 */
export function assertExtensionRequest(headers: Headers): void {
  if (!LOCAL_HOST.test(headers.get("host") ?? "")) throw new HttpError(403, "requests must use localhost");
  const origin = headers.get("origin");
  if (origin && !origin.startsWith("chrome-extension://")) throw new HttpError(403, "foreign origin refused");
  const expected = process.env.EXT_TOKEN ?? "";
  if (!expected) throw new HttpError(503, "no extension token yet: run `npm run ext:token` and restart");
  if (!checkToken(headers.get("authorization"), expected)) throw new HttpError(401, "bad token");
}

export async function handleExt(req: Request, fn: () => Promise<Response>): Promise<Response> {
  try {
    assertExtensionRequest(req.headers);
    return await fn();
  } catch (e) {
    if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
    if (e instanceof ZodError) return Response.json({ error: e.issues.map((i) => i.message).join("; ") }, { status: 400 });
    console.error("ext api error", e);
    return Response.json({ error: "internal error" }, { status: 500 });
  }
}
