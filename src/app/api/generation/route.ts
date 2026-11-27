import { handle } from "../../../lib/api";
import { BLOCKED, listTasks } from "../../../gen/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The "Needs you" inbox: every task that is waiting on a person. */
export function GET(req: Request) {
  return handle(req, async () => Response.json({ tasks: await listTasks({ statuses: BLOCKED }), siteUrl: process.env.GEN_SITE_URL ?? null }));
}
