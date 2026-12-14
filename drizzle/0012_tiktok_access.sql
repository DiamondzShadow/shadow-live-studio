ALTER TABLE "connections" ADD COLUMN "access_token_enc" text;--> statement-breakpoint
ALTER TABLE "connections" ADD COLUMN "access_expires_at" timestamp with time zone;