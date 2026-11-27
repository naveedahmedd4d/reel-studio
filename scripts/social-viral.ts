/**
 * ONE paid Apify run: recent Instagram reels or TikTok videos under some Pakistani hashtags, ranked by views per hour.
 * Prints the list, saves the raw Apify items and the ranking as JSON, and adds the videos to the Discover feed.
 * (The Discover page has the same thing as a daily Auto switch with editable numbers.)
 *
 *   npm run ig:viral                                      Instagram; defaults: pakistan, lahore, karachi, pakistanireels, 40 each
 *   npm run tiktok:viral                                  TikTok; defaults: pakistan, pakistanitiktok, lahore, karachi, 40 each
 *   npm run tiktok:viral -- --hashtags pakistan,funny --per 10 --min-views 50000 --top 10
 *   npm run ig:viral -- --dry                             show what would be sent, spend nothing
 *   npm run ig:viral -- --no-save                         do not touch the Discover feed
 *
 * Needs APIFY_TOKEN in .env or .env.local. One run asks for (hashtags x per) items at most (hard caps: 6 hashtags, 100 each).
 */
import { parseArgs } from "node:util";
import { connect } from "../src/db/client";
import { DEFAULTS, formatRanked, parseHashtags, parsePerHashtag, planRun, type SocialPlatform } from "../src/discover/instagram";
import { upsertCandidates } from "../src/discover/run";
import { loadEnv } from "../src/lib/env";
import { collectViral } from "../src/viral/core";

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
  console.log(`${platform} plan: ${plan.hashtags.map((h) => `#${h}`).join(" ")}, up to ${plan.perHashtag} each = at most ${plan.maxItems} items, one Apify run`);
  if (values.dry) { console.log("dry run: nothing sent."); process.exit(0); }

  const token = process.env.APIFY_TOKEN;
  if (!token) throw new Error("APIFY_TOKEN is not set. Create an Apify API token and put APIFY_TOKEN=... in .env (never in chat).");

  const now = new Date();
  const c = await collectViral({
    platform, hashtags: plan.hashtags, perHashtag: plan.perHashtag, token, now,
    dataDir: process.env.DATA_DIR ?? process.cwd(), minViews: Number(values["min-views"] ?? 0),
  });
  console.log(`apify returned ${c.itemCount} item(s); raw items saved: ${c.rawPath}`);
  if (c.unreadable) throw new Error("none of the items could be read (no link or id). Open the raw file and check the field names.");
  if (c.itemCount && !c.ranked.length) console.log("no item had a view count above the minimum; check the raw file's view field names.");

  console.log(`\n${c.ranked.length} video(s) ranked by views per hour (PK = looks Pakistani):\n`);
  console.log(formatRanked(c.ranked, top, now));
  console.log(`\nsaved: ${c.listPath}`);

  if (!values["no-save"] && c.ranked.length) {
    const { db, pool } = connect();
    try {
      const added = await upsertCandidates(db, c.ranked.map(({ perHour: _p, ...row }) => row), null);
      console.log(`Discover feed: ${added} new, ${c.ranked.length - added} already there. Open /discover and pick "${platform === "instagram" ? "Instagram" : "TikTok"}".`);
    } finally { await pool.end(); }
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
