/**
 * Reads the real YouTube region chart and prints the top rows by "viral now" (views per hour).
 * Fetch only: it never touches the database. Costs about 1 YouTube quota unit.
 *   npm run trending:smoke -- [REGION]      (default PK)
 */
import { viralScore } from "../src/discover/normalize";
import { youtubeApiTrending } from "../src/discover/providers";
import { loadEnv } from "../src/lib/env";

loadEnv();
const region = (process.argv[2] ?? "PK").toUpperCase();
const key = process.env.YOUTUBE_API_KEY;
if (!key) {
  console.error("YOUTUBE_API_KEY is not set (put it in .env or .env.local)");
  process.exit(1);
}

const rows = await youtubeApiTrending(key, region, 50);
const now = new Date();
const ranked = rows.map((r) => ({ ...r, perHour: viralScore(r.views, r.postedAt, now) })).sort((a, b) => b.perHour - a.perHour);
console.log(`${rows.length} videos trending in ${region}; top by views per hour:`);
for (const [i, r] of ranked.slice(0, 10).entries()) {
  const hours = r.postedAt ? Math.round((now.getTime() - r.postedAt.getTime()) / 3_600_000) : null;
  console.log(`${String(i + 1).padStart(2)}. ${String(r.perHour).padStart(8)}/h  ${String(r.views ?? "?").padStart(10)} views  ${hours ?? "?"}h old  ${(r.title ?? "").slice(0, 55)}`);
}
if (!rows.length) { console.error("the chart came back empty"); process.exit(1); }
