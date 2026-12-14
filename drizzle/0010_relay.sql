ALTER TABLE "live_sessions" ADD COLUMN "relay_room" text;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "relay_ingress_id" text;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "relay_egress_id" text;