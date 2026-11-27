import { sql } from "drizzle-orm";
import { getDb } from "../../../db/client";
import { handle } from "../../../lib/api";
import { capabilities } from "../../../discover/providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SORTS: Record<string, string> = {
  trending: "greatest(coalesce(c.views, 0), 0) / greatest(1, extract(epoch from (now() - coalesce(c.posted_at, now() - interval '30 days'))) / 86400) desc",
  newest: "c.posted_at desc nulls last",
  views: "c.views desc nulls last",
};

/** The feed: candidates with their source, ranked. `?sort=trending|newest|views&platform=youtube`. */
export function GET(req: Request) {
  return handle(req, async () => {
    const q = new URL(req.url).searchParams;
    const order = SORTS[q.get("sort") ?? "trending"] ?? SORTS.trending!;
    const platform = ["youtube", "instagram", "tiktok", "other"].includes(q.get("platform") ?? "") ? q.get("platform") : null;
    const { db } = getDb();
    const res = await db.execute(sql`
      select c.id, c.platform, c.url, c.title, c.views, c.likes, c.duration_sec as "durationSec", c.posted_at as "postedAt",
        c.thumbnail_url as "thumbnailUrl", c.status, s.handle as "sourceHandle",
        round(coalesce(c.views, 0) / greatest(1, extract(epoch from (now() - coalesce(c.posted_at, now() - interval '30 days'))) / 86400))::bigint as "perDay"
      from candidates c left join sources s on s.id = c.source_id
      where c.status <> 'dismissed' and (${platform}::text is null or c.platform = ${platform})
      order by ${sql.raw(order)} limit 60`);
    return Response.json({ candidates: res.rows, modes: capabilities() });
  });
}
