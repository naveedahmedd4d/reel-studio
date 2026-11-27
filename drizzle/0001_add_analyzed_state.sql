ALTER TABLE "reels" DROP CONSTRAINT "reels_state_chk";--> statement-breakpoint
ALTER TABLE "reels" ADD CONSTRAINT "reels_state_chk" CHECK ("reels"."state" in ('new','analyzing','analyzed','scripted','waiting_clips','aligning','built','failed'));
