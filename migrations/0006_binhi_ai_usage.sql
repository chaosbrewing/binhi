-- binhi:compatibility-reviewed: Additive AI usage table (Task 5). It creates one new, empty table, binhi_ai_usage, that no older build reads or writes; no existing table, column, row or insert changes. The foreign key to binhi_users is on that new table only, so older builds, which never insert into it, cannot be rejected by it; the two indexes are plain (not unique). The table holds counts and ids only, never sentences or answers. Older builds keep working against this schema; on an application rollback leave the table in place (dropping it would lose the day's allowance counts). Production application still needs the release checklist and a backup, and is a separate founder approval.
CREATE TABLE IF NOT EXISTS "binhi_ai_usage" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"ai_group" text NOT NULL,
	"day" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"outcome" text DEFAULT 'reserved' NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"project_id" text
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "binhi_ai_usage" ADD CONSTRAINT "binhi_ai_usage_user_id_binhi_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."binhi_users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "binhi_ai_usage_user_day_idx" ON "binhi_ai_usage" USING btree ("user_id","day");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "binhi_ai_usage_group_day_idx" ON "binhi_ai_usage" USING btree ("ai_group","day");