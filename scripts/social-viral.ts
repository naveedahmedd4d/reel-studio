/**
 * ONE paid Apify run: recent Instagram reels or TikTok videos under some Pakistani hashtags, ranked by views per hour.
 * Prints the list, saves the raw Apify items and the ranking as JSON, and adds the videos to the Discover feed.
 *
 *   npm run ig:viral                                      Instagram; defaults: pakistan, lahore, karachi, pakistanireels, 40 each
 *   npm run tiktok:viral                                  TikTok; defaults: pakistan, pakistanitiktok, lahore, karachi, 40 each
 *   npm run tiktok:viral -- --hashtags pakistan,funny --per 60 --min-views 50000 --top 25
 *   npm run ig:viral -- --dry                             show what would be sent, spend nothing
 *   npm run ig:viral -- --no-save                         do not touch the Discover feed
 *
 * Needs APIFY_TOKEN in .env or .env.local. Check the cost in your Apify console: one run asks for
 * (hashtags x per) items at most (hard caps: 6 hashtags, 100 each).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { connect } from "../src/db/client";
import { DEFAULTS, formatRanked, parseHashtags, parsePerHashtag, planRun, rankViral, type SocialPlatform } from "../src/discover/instagram";
import { normalizeApify, type CandidateInput } from "../src/discover/normalize";
import { apifyHashtagItems } from "../src/discover/providers";
import { upsertCandidates } from "../src/discover/run";
import { loadEnv } from "../src/lib/env";

loadEnv();

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    hashtags: { type: "string" }, per: { type: "string" }, top: { type: "string" }, "min-views": { type: "string" },
    dry: { type: "boolean", default: false }, "no-save": { type: "boolean", default: false },
  },
});

const platform = positionals[0] as SocialPlatform | undefined;
if (platform !== "instagram" && platform !== "tiktok") {
  console.error("usage: npm run ig:viral | npm run tiktok:viral   [-- --hashtags a,b --per 40 --min-views N --top 20 --dry --no-save]");
  process.exit(1);
}

try {
  const plan = planRun(parseHashtags(values.hashtags, DEFAULTS[platform].hashtags), parsePerHashtag(values.per));
  const top = Number(values.top ?? 20);
  const minViews = Number(values["min-views"] ?? 0);
  console.log(`${platform} plan: ${plan.hashtags.map((h) => `#${h}`).join(" ")}, up to ${plan.perHashtag} reels each = at most ${plan.maxItems} items, one Apify run`);
  if (values.dry) { console.log("dry run: nothing sent."); process.exit(0); }

  const token = process.env.APIFY_TOKEN;
  if (!token) throw new Error("APIFY_TOKEN is not set. Create an Apify API token and put APIFY_TOKEN=... in .env (never in chat).");

  const now = new Date();
  const items = await apifyHashtagItems(token, platform, plan.hashtags, plan.perHashtag);
  console.log(`apify returned ${items.length} item(s)`);

  const outDir = path.join(process.env.DATA_DIR ?? process.cwd(), "feeds");
  mkdirSync(outDir, { recursive: true });
  const stamp = now.toISOString().slice(0, 10);
  const rawPath = path.join(outDir, `${platform}-${stamp}-raw.json`);
  writeFileSync(rawPath, JSON.stringify(items, null, 2)); // saved first: the run is paid for even if mapping needs a tweak
  console.log(`raw items saved: ${rawPath}`);

  const rows = items.flatMap((i) => { const c = normalizeApify(i, platform); return c ? [c] : []; });
  if (items.length && !rows.length) throw new Error("none of the items could be read (no link or id). Open the raw file and check the field names.");
  const ranked = rankViral(rows, now, minViews);
  if (rows.length && !ranked.length) console.log("no item had a view count above the minimum; check the raw file's view field names.");

  const listPath = path.join(outDir, `${platform}-${stamp}.json`);
  writeFileSync(listPath, JSON.stringify({ date: stamp, hashtags: plan.hashtags, count: ranked.length, videos: ranked }, null, 2));
  console.log(`\n${ranked.length} video(s) ranked by views per hour (PK = looks Pakistani):\n`);
  console.log(formatRanked(ranked, top, now));
  console.log(`\nsaved: ${listPath}`);

  if (!values["no-save"] && ranked.length) {
    const { db, pool } = connect();
    try {
      const forFeed: CandidateInput[] = ranked.map(({ perHour: _p, ...c }) => c);
      const added = await upsertCandidates(db, forFeed, null);
      console.log(`Discover feed: ${added} new, ${forFeed.length - added} already there. Open /discover and pick "${platform === "instagram" ? "Instagram" : "TikTok"}".`);
    } finally { await pool.end(); }
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
