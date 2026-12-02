import { sql } from "drizzle-orm";
import { getDb } from "../../../db/client";
import { dataDir, handle } from "../../../lib/api";
import { candidateRows } from "../../../discover/rows";
import { capabilities } from "../../../discover/providers";
import { refreshLlmRuntime } from "../../../llm/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SORTS: Record<string, string> = {
  viral: "greatest(coalesce(c.views, 0), 0) / greatest(1, extract(epoch from (now() - coalesce(c.posted_at, now() - interval '30 days'))) / 3600) desc",
  trending: "greatest(coalesce(c.views, 0), 0) / greatest(1, extract(epoch from (now() - coalesce(c.posted_at, now() - interval '30 days'))) / 86400) desc",
  newest: "c.posted_at desc nulls last",
  views: "c.views desc nulls last",
};

/**
 * The feed: videos nobody has picked yet, ranked. Picked ones live in My Studio (/api/studio).
 * `?sort=viral|trending|newest|views&platform=youtube&scope=trending&pk=1` (pk=1: Pakistani content only).
 */
export function GET(req: Request) {
  return handle(req, async () => {
    const q = new URL(req.url).searchParams;
    const order = SORTS[q.get("sort") ?? "trending"] ?? SORTS.trending!;
    const platform = ["youtube", "instagram", "tiktok", "other"].includes(q.get("platform") ?? "") ? q.get("platform") : null;
    const trendingOnly = q.get("scope") === "trending";
    const pakistaniOnly = q.get("pk") === "1";
    const { db } = getDb();
    await refreshLlmRuntime(db); // so a token saved in Settings shows as "apify"
    const where = sql`c.status = 'new' and (${platform}::text is null or c.platform = ${platform})
        and (${trendingOnly}::boolean is not true or s.handle like 'trending:%')
        and (${pakistaniOnly}::boolean is not true or c.pakistani is true)`;
    return Response.json({ candidates: await candidateRows(db, dataDir(), where, sql.raw(order), 60), modes: capabilities() });
  });
}
