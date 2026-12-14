DROP INDEX "channels_owner_idx";--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "livepeer_stream_id" text;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "playback_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "channels_owner_key" ON "channels" USING btree ("owner_id");