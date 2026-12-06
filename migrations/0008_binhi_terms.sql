ALTER TABLE "binhi_users" ADD COLUMN "terms_accepted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "binhi_users" ADD COLUMN "terms_version" text;--> statement-breakpoint
ALTER TABLE "binhi_users" ADD COLUMN "purged_at" timestamp with time zone;