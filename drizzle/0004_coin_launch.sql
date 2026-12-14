ALTER TABLE "channels" ADD COLUMN "coin_name" text;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "coin_curve" text;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "coin_pair" text;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "coin_status" text;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "coin_request_id" uuid;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "coin_tx" text;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "coin_error" text;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "coin_launched_at" timestamp with time zone;