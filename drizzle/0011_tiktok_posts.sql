CREATE TABLE "tiktok_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"live_session_id" uuid NOT NULL,
	"start_seconds" integer NOT NULL,
	"duration_seconds" integer NOT NULL,
	"caption" text DEFAULT '' NOT NULL,
	"privacy" text NOT NULL,
	"allow_comment" boolean DEFAULT false NOT NULL,
	"allow_duet" boolean DEFAULT false NOT NULL,
	"allow_stitch" boolean DEFAULT false NOT NULL,
	"promotes" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"publish_id" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "recording_key" text;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "recording_status" text;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "recording_egress_id" text;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "recording_seconds" integer;--> statement-breakpoint
ALTER TABLE "tiktok_posts" ADD CONSTRAINT "tiktok_posts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tiktok_posts" ADD CONSTRAINT "tiktok_posts_live_session_id_live_sessions_id_fk" FOREIGN KEY ("live_session_id") REFERENCES "public"."live_sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tiktok_posts_session_idx" ON "tiktok_posts" USING btree ("live_session_id");