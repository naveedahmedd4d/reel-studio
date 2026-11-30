import { sql } from "drizzle-orm";
import { getDb } from "../../../db/client";
import { dataDir, handle } from "../../../lib/api";
import { candidateRows } from "../../../discover/rows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** My Studio: the videos picked from Discover or pasted as links, newest first. */
export function GET(req: Request) {
  return handle(req, async () => {
    const { db } = getDb();
    return Response.json({ candidates: await candidateRows(db, dataDir(), sql`c.status in ('studio', 'selected')`, sql`c.id desc`, 200) });
  });
}
