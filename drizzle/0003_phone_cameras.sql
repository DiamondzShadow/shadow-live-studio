CREATE TABLE "cameras" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel_id" uuid NOT NULL,
	"name" text NOT NULL,
	"token" text NOT NULL,
	"stream_input_id" text,
	"last_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "program_input_id" text;--> statement-breakpoint
ALTER TABLE "cameras" ADD CONSTRAINT "cameras_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cameras_token_key" ON "cameras" USING btree ("token");--> statement-breakpoint
CREATE INDEX "cameras_channel_idx" ON "cameras" USING btree ("channel_id");