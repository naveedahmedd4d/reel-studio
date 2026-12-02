import { sql } from "drizzle-orm";
import {
  bigint, boolean, check, doublePrecision, index, integer, jsonb, pgTable, serial, text, timestamp, unique,
} from "drizzle-orm/pg-core";

const now = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const REEL_STATES = ["new", "analyzing", "analyzed", "scripted", "waiting_clips", "aligning", "built", "failed"] as const;
export const JOB_STATUSES = ["queued", "running", "done", "failed", "waiting_for_quota", "cancelled"] as const;
export const TASK_STATUSES = [
  "queued", "opening", "uploading_refs", "submitting", "generating", "downloading", "done",
  "needs_login", "needs_captcha", "needs_human", "out_of_credits", "failed",
] as const;

export const sources = pgTable("sources", {
  id: serial("id").primaryKey(),
  platform: text("platform").notNull(), // youtube | instagram | tiktok
  handle: text("handle").notNull(),
  follow: boolean("follow").notNull().default(true),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  createdAt: now(),
}, (t) => [unique().on(t.platform, t.handle)]);

export const candidates = pgTable("candidates", {
  id: serial("id").primaryKey(),
  sourceId: integer("source_id").references(() => sources.id, { onDelete: "set null" }),
  platform: text("platform").notNull(),
  platformVideoId: text("platform_video_id").notNull(),
  url: text("url"),
  title: text("title"),
  views: bigint("views", { mode: "number" }),
  likes: bigint("likes", { mode: "number" }),
  durationSec: doublePrecision("duration_sec"),
  postedAt: timestamp("posted_at", { withTimezone: true }),
  thumbnailUrl: text("thumbnail_url"),
  channelTitle: text("channel_title"),
  channelCountry: text("channel_country"), // two-letter code the channel set on YouTube, when it set one
  language: text("language"), // the video's declared audio or default language, e.g. "ur"
  pakistani: boolean("pakistani"), // our best guess from country, language, script and keywords; null = not worked out yet
  status: text("status").notNull().default("new"), // new | selected | dismissed
  createdAt: now(),
}, (t) => [unique().on(t.platform, t.platformVideoId)]);

/** The daily "what is viral" run per platform: the Auto switch, its numbers, and what the last run did. */
export const viralSettings = pgTable("viral_settings", {
  platform: text("platform").primaryKey(), // instagram | tiktok
  enabled: boolean("enabled").notNull().default(false),
  hashtags: jsonb("hashtags").notNull().default(sql`'[]'::jsonb`),
  perHashtag: integer("per_hashtag").notNull().default(10),
  runHour: integer("run_hour").notNull().default(9), // local hour (0-23) the daily run is due from
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  lastStatus: text("last_status"), // "ok" or an error message
  lastItems: integer("last_items"),
  lastNew: integer("last_new"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check("viral_platform_chk", sql`${t.platform} in ('instagram','tiktok')`),
  check("viral_per_chk", sql`${t.perHashtag} between 1 and 100`),
  check("viral_hour_chk", sql`${t.runHour} between 0 and 23`),
]);

/** The one login for this app: a salted password hash and the secret that signs session cookies. At most one row. */
export const appAuth = pgTable("app_auth", {
  id: integer("id").primaryKey().default(1),
  passwordHash: text("password_hash").notNull(),
  sessionSecret: text("session_secret").notNull(),
  createdAt: now(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check("app_auth_single_chk", sql`${t.id} = 1`)]);

export const reels = pgTable("reels", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title"),
  candidateId: integer("candidate_id").references(() => candidates.id, { onDelete: "set null" }),
  language: text("language").notNull().default("ur"), // ur | en | mixed
  audioSource: text("audio_source").notNull().default("tts"), // clip_voice | tts | original
  state: text("state").notNull().default("new"),
  originalKey: text("original_key"),
  createdAt: now(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check("reels_state_chk", sql`${t.state} in ('new','analyzing','analyzed','scripted','waiting_clips','aligning','built','failed')`),
  check("reels_audio_chk", sql`${t.audioSource} in ('clip_voice','tts','original')`),
  check("reels_slug_chk", sql`${t.slug} ~ '^[a-z0-9][a-z0-9-]*$'`),
]);

const versioned = (name: string) =>
  pgTable(name, {
    id: serial("id").primaryKey(),
    reelId: integer("reel_id").notNull().references(() => reels.id, { onDelete: "cascade" }),
    version: integer("version").notNull().default(1),
    json: jsonb("json").notNull(),
    createdAt: now(),
  }, (t) => [unique().on(t.reelId, t.version)]);

export const beats = versioned("beats");
export const scripts = versioned("scripts");

export const timelines = pgTable("timelines", {
  id: serial("id").primaryKey(),
  reelId: integer("reel_id").notNull().references(() => reels.id, { onDelete: "cascade" }),
  lang: text("lang").notNull(), // ur | en
  version: integer("version").notNull().default(1),
  json: jsonb("json").notNull(),
  createdAt: now(),
}, (t) => [unique().on(t.reelId, t.lang, t.version)]);

export const clips = pgTable("clips", {
  id: serial("id").primaryKey(),
  reelId: integer("reel_id").notNull().references(() => reels.id, { onDelete: "cascade" }),
  slot: text("slot").notNull(),
  status: text("status").notNull().default("missing"), // missing | ready
  key: text("key"),
  durationSec: doublePrecision("duration_sec"),
  speechSegments: jsonb("speech_segments"),
  warnings: jsonb("warnings").notNull().default(sql`'[]'::jsonb`),
  createdAt: now(),
}, (t) => [unique().on(t.reelId, t.slot), check("clips_status_chk", sql`${t.status} in ('missing','ready')`)]);

/** Registry of files on disk. `key` is relative to DATA_DIR. Used by Rescan to detect drift. */
export const files = pgTable("files", {
  id: serial("id").primaryKey(),
  reelId: integer("reel_id").references(() => reels.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // original | clip | voice | final | frames
  lang: text("lang"),
  key: text("key").notNull().unique(),
  bytes: bigint("bytes", { mode: "number" }),
  sha256: text("sha256"),
  createdAt: now(),
}, (t) => [index("files_reel_idx").on(t.reelId)]);

export const generationTasks = pgTable("generation_tasks", {
  id: serial("id").primaryKey(),
  reelId: integer("reel_id").notNull().references(() => reels.id, { onDelete: "cascade" }),
  slot: text("slot").notNull(),
  prompt: text("prompt").notNull(),
  referenceKeys: jsonb("reference_keys").notNull().default(sql`'[]'::jsonb`),
  settings: jsonb("settings").notNull().default(sql`'{}'::jsonb`),
  status: text("status").notNull().default("queued"),
  blockedReason: text("blocked_reason"),
  screenshotKey: text("screenshot_key"),
  attempts: integer("attempts").notNull().default(0),
  clipKey: text("clip_key"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: now(),
}, (t) => [
  check("tasks_status_chk", sql`${t.status} in ('queued','opening','uploading_refs','submitting','generating','downloading','done','needs_login','needs_captcha','needs_human','out_of_credits','failed')`),
  index("tasks_status_idx").on(t.status),
]);

export const jobs = pgTable("jobs", {
  id: serial("id").primaryKey(),
  type: text("type").notNull(), // allowlist enforced in code
  reelId: integer("reel_id").references(() => reels.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("queued"),
  payload: jsonb("payload").notNull().default(sql`'{}'::jsonb`),
  logTail: text("log_tail").notNull().default(""),
  progress: doublePrecision("progress"),
  error: text("error"),
  attempts: integer("attempts").notNull().default(0),
  lockedBy: text("locked_by"),
  retryAt: timestamp("retry_at", { withTimezone: true }),
  createdAt: now(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check("jobs_status_chk", sql`${t.status} in ('queued','running','done','failed','waiting_for_quota','cancelled')`),
  index("jobs_queue_idx").on(t.status, t.retryAt),
]);

export const worker = pgTable("worker", {
  id: text("id").primaryKey(),
  lastHeartbeat: timestamp("last_heartbeat", { withTimezone: true }).notNull().defaultNow(),
  version: text("version"),
});

/** Access tokens for the Chrome extension. Only a SHA-256 hash is stored; the token itself is shown once, when it is made. */
export const apiTokens = pgTable("api_tokens", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  prefix: text("prefix").notNull(), // first few characters, to tell tokens apart in the list
  scopes: jsonb("scopes").notNull().default(sql`'["extension"]'::jsonb`),
  createdAt: now(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (t) => [index("api_tokens_active_idx").on(t.revokedAt)]);

/** Wrong-password counts per visitor (a hash of their address) and one shared "*" row. Used when THROTTLE_STORE=db. */
export const loginAttempts = pgTable("login_attempts", {
  key: text("key").primaryKey(),
  failures: jsonb("failures").notNull().default(sql`'[]'::jsonb`), // milliseconds since 1970 of recent wrong tries
  lockedUntil: bigint("locked_until", { mode: "number" }).notNull().default(0), // milliseconds since 1970
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Small app-wide settings (the Claude LLM gateway address and its sealed key). Secrets here are encrypted with SETTINGS_ENCRYPTION_KEY. */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
