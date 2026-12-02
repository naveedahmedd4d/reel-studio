import { pushPrefix, storeFromEnv } from "../storage";
import { getApifyToken } from "../llm/runtime";
import { mkdirSync, statSync, readdirSync } from "node:fs";
import path from "node:path";
import { and, eq, inArray, sql } from "drizzle-orm";
import { dataDir } from "../analyze/run";
import * as t from "../db/schema";
import { enqueue, type Db } from "../jobs/queue";
import { slugify } from "../lib/security";
import type { JobContext } from "../worker/handlers";
import type { CandidateInput } from "./normalize";
import { detectPlatform, parseTrendingHandle } from "./normalize";
import { apifyProfile, capabilities, runYtdlp, youtubeApiChannel, youtubeApiTrending, ytdlpList, ytdlpMetadata } from "./providers";

const LIMIT = 20;
const TRENDING_LIMIT = 50;

/** Insert new candidates and refresh the numbers of known ones (their status is kept). Returns how many were new. */
export async function upsertCandidates(db: Db, rows: CandidateInput[], sourceId: number | null): Promise<number> {
  let added = 0;
  for (const c of rows) {
    const res = await db.insert(t.candidates).values({ ...c, sourceId }).onConflictDoUpdate({
      target: [t.candidates.platform, t.candidates.platformVideoId],
      set: { views: sql`coalesce(excluded.views, ${t.candidates.views})`, likes: sql`coalesce(excluded.likes, ${t.candidates.likes})`,
        title: sql`coalesce(excluded.title, ${t.candidates.title})`, thumbnailUrl: sql`coalesce(excluded.thumbnail_url, ${t.candidates.thumbnailUrl})`,
        postedAt: sql`coalesce(excluded.posted_at, ${t.candidates.postedAt})`, durationSec: sql`coalesce(excluded.duration_sec, ${t.candidates.durationSec})`,
        channelTitle: sql`coalesce(excluded.channel_title, ${t.candidates.channelTitle})`, channelCountry: sql`coalesce(excluded.channel_country, ${t.candidates.channelCountry})`,
        language: sql`coalesce(excluded.language, ${t.candidates.language})`, pakistani: sql`coalesce(excluded.pakistani, ${t.candidates.pakistani})` },
    }).returning({ inserted: sql<boolean>`(xmax = 0)` });
    if (res[0]?.inserted) added++;
  }
  return added;
}

/** fetch_link: read one pasted link's details (no download) and list it in the feed. */
export async function fetchLink({ job, log }: JobContext, db: Db): Promise<void> {
  const { url } = job.payload as { url: string };
  if (!detectPlatform(url)) throw new Error("that does not look like a link");
  const c = await ytdlpMetadata(url);
  await upsertCandidates(db, [c], null);
  // A pasted link goes straight to My Studio, even if it was in the feed or hidden before.
  await db.update(t.candidates).set({ status: "studio" }).where(and(eq(t.candidates.platform, c.platform), eq(t.candidates.platformVideoId, c.platformVideoId), inArray(t.candidates.status, ["new", "dismissed"])));
  await log(`added: ${c.title ?? c.platformVideoId} (${c.platform}${c.views != null ? `, ${c.views} views` : ""})`);
}

/** sync_source: fetch the newest videos of a followed channel with the best method available. */
export async function syncSource({ job, log }: JobContext, db: Db): Promise<void> {
  const { sourceId } = job.payload as { sourceId: number };
  const [src] = await db.select().from(t.sources).where(eq(t.sources.id, sourceId));
  if (!src) throw new Error("source not found");
  const platform = src.platform as "youtube" | "instagram" | "tiktok";
  const region = parseTrendingHandle(src.handle);
  const mode = capabilities()[platform];
  await log(region ? `syncing what is trending in ${region} using the YouTube API` : `syncing ${src.handle} (${platform}) using ${mode}`);
  let rows: CandidateInput[];
  try {
    if (region) {
      if (platform !== "youtube" || !process.env.YOUTUBE_API_KEY) throw new Error("trending needs YOUTUBE_API_KEY (YouTube's official API). Put it in .env or .env.local");
      rows = await youtubeApiTrending(process.env.YOUTUBE_API_KEY, region, TRENDING_LIMIT);
    } else if (mode === "api") rows = await youtubeApiChannel(src.handle, process.env.YOUTUBE_API_KEY!, LIMIT);
    else if (mode === "apify" && platform !== "youtube") rows = await apifyProfile(platform, src.handle, getApifyToken(), LIMIT);
    else if (mode === "manual") throw new Error("yt-dlp is not installed and no API key is set");
    else rows = await ytdlpList(sourceUrlFor(platform, src.handle), LIMIT);
  } catch (e) {
    const hint = platform === "youtube" ? "" : " Instagram and TikTok often block automated reading. Paste links instead, or add your Apify token in Settings.";
    throw new Error(`${e instanceof Error ? e.message : e}.${hint}`);
  }
  const added = await upsertCandidates(db, rows, src.id);
  await db.update(t.sources).set({ lastSyncedAt: sql`now()` }).where(eq(t.sources.id, src.id));
  await log(`found ${rows.length} video(s), ${added} new`);
}

const sourceUrlFor = (p: "youtube" | "instagram" | "tiktok", h: string) =>
  p === "youtube" ? (h.startsWith("@") ? `https://www.youtube.com/${h}/videos` : `https://www.youtube.com/channel/${h}/videos`)
    : p === "tiktok" ? `https://www.tiktok.com/${h}` : `https://www.instagram.com/${h}/reels/`;

/** download_video: fetch the chosen video, make a reel from it and start analyzing. The video stays on this Mac. */
export async function downloadVideo({ job, log, progress }: JobContext, db: Db): Promise<void> {
  const { candidateId } = job.payload as { candidateId: number };
  const [cand] = await db.select().from(t.candidates).where(eq(t.candidates.id, candidateId));
  if (!cand?.url) throw new Error("video not found in the feed");
  const url = cand.url;

  const base = slugify(cand.title ?? `${cand.platform}-${cand.platformVideoId}`);
  let slug = base;
  for (let i = 2; (await db.select({ id: t.reels.id }).from(t.reels).where(eq(t.reels.slug, slug))).length > 0; i++) slug = `${base}-${i}`;
  const dir = path.join(dataDir(), "projects", slug, "original");
  mkdirSync(dir, { recursive: true });

  await log(`downloading ${url}`);
  await runYtdlp([
    "--no-playlist", "--no-warnings", "--max-filesize", "500M",
    "-f", "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b", "--merge-output-format", "mp4",
    "-o", path.join(dir, "original.%(ext)s"), url,
  ], 15 * 60_000);
  await progress(0.8);
  const file = readdirSync(dir).find((f) => /\.(mp4|mkv|webm|mov)$/i.test(f));
  if (!file) throw new Error("download finished but no video file was written");
  const key = `projects/${slug}/original/${file}`;
  const bytes = statSync(path.join(dir, file)).size;

  // Upload before the reel exists, so a failed upload leaves nothing half made. With a shared file store (the cloud, or the website on Vercel) the video must be there too, or a cloud analyze would not find it.
  const store = storeFromEnv(process.env);
  if (store) {
    const sent = await pushPrefix(store, dataDir(), `projects/${slug}/`);
    await log(`uploaded the video to the file store (${(sent.bytes / 1e6).toFixed(1)} MB)`);
  }
  const [reel] = await db.insert(t.reels).values({ slug, title: cand.title ?? slug, candidateId: cand.id, language: "ur", audioSource: "clip_voice", originalKey: key }).returning({ id: t.reels.id });
  await db.insert(t.files).values({ reelId: reel!.id, kind: "original", key, bytes });
  await db.update(t.candidates).set({ status: "selected" }).where(eq(t.candidates.id, cand.id));
  await enqueue(db, "analyze", { reelSlug: slug }, reel!.id);
  await log(`created reel '${slug}' (${(bytes / 1e6).toFixed(1)} MB), analyze queued`);
}
