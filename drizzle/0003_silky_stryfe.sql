CREATE TABLE "viral_settings" (
	"platform" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"hashtags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"per_hashtag" integer DEFAULT 10 NOT NULL,
	"run_hour" integer DEFAULT 9 NOT NULL,
	"last_run_at" timestamp with time zone,
	"last_status" text,
	"last_items" integer,
	"last_new" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "viral_platform_chk" CHECK ("viral_settings"."platform" in ('instagram','tiktok')),
	CONSTRAINT "viral_per_chk" CHECK ("viral_settings"."per_hashtag" between 1 and 100),
	CONSTRAINT "viral_hour_chk" CHECK ("viral_settings"."run_hour" between 0 and 23)
);
