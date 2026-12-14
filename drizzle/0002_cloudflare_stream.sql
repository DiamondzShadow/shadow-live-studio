ALTER TABLE "channels" ADD COLUMN "stream_input_id" text;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "stream_input_id" text;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "last_heartbeat_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "channels" DROP COLUMN "livepeer_stream_id";--> statement-breakpoint
ALTER TABLE "channels" DROP COLUMN "playback_id";--> statement-breakpoint
ALTER TABLE "live_sessions" DROP COLUMN "livepeer_stream_id";--> statement-breakpoint
ALTER TABLE "live_sessions" DROP COLUMN "playback_id";