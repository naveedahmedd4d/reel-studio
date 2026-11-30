import { existsSync } from "node:fs";
import path from "node:path";
import { sql, type SQL } from "drizzle-orm";
import type { getDb } from "../db/client";
import { voiceKeys } from "../voice/script";
import { savedAudioKey } from "./audio";

type Db = ReturnType<typeof getDb>["db"];

/** Candidate cards as the pages show them: ranking numbers, saved voice and script files, and running jobs. */
export async function candidateRows(db: Db, dir: string, where: SQL, order: SQL, limit: number) {
  const res = await db.execute(sql`
    select c.id, c.platform, c.url, c.title, c.views, c.likes, c.duration_sec as "durationSec", c.posted_at as "postedAt",
      c.thumbnail_url as "thumbnailUrl", c.status, s.handle as "sourceHandle", c.channel_title as "channelTitle", c.pakistani, c.platform_video_id as "videoId",
      round(coalesce(c.views, 0) / greatest(1, extract(epoch from (now() - coalesce(c.posted_at, now() - interval '30 days'))) / 86400))::bigint as "perDay",
      round(coalesce(c.views, 0) / greatest(1, extract(epoch from (now() - coalesce(c.posted_at, now() - interval '30 days'))) / 3600))::bigint as "perHour"
    from candidates c left join sources s on s.id = c.source_id
    where ${where} order by ${order} limit ${limit}`);
  // Which jobs are running right now, to show "Downloading voice…" and the like.
  const busyRows = await db.execute(sql`select type, payload->>'candidateId' as id from jobs where type in ('download_audio', 'voice_script', 'voice_reel') and status in ('queued', 'running')`);
  const busy = new Set((busyRows.rows as { type: string; id: string }[]).map((r) => `${r.type}:${r.id}`));
  return (res.rows as { id: number; platform: string; videoId: string }[]).map(({ videoId, ...row }) => {
    const k = voiceKeys(row.platform, videoId);
    const saved = (key: string) => (existsSync(path.join(dir, key)) ? key : null);
    return {
      ...row, audioKey: savedAudioKey(dir, row.platform, videoId), audioBusy: busy.has(`download_audio:${row.id}`),
      scriptKey: saved(k.scriptText), transcriptKey: saved(k.transcriptText), scriptBusy: busy.has(`voice_script:${row.id}`), reelBusy: busy.has(`voice_reel:${row.id}`),
    };
  });
}
