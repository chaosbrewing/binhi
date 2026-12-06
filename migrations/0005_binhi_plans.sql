-- binhi:compatibility-reviewed: Additive plans table (Task 4). It creates one new, empty table, binhi_subscriptions, that no older build reads or writes; no existing table, column, row or insert changes. The foreign key to binhi_users and the unique index on user_id are on that new table only, so older builds, which never insert into it, cannot be rejected by them. Older builds keep working against this schema; on an application rollback leave the table in place (dropping it would lose any plan rows written later). Production application still needs the release checklist and a backup, and is a separate founder approval.
CREATE TABLE IF NOT EXISTS "binhi_subscriptions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"plan" text NOT NULL,
	"status" text NOT NULL,
	"provider" text,
	"provider_customer_id" text,
	"provider_subscription_id" text,
	"current_period_end" timestamp with time zone,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"past_due_since" timestamp with time zone,
	"last_event_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "binhi_subscriptions" ADD CONSTRAINT "binhi_subscriptions_user_id_binhi_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."binhi_users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "binhi_subscriptions_user_idx" ON "binhi_subscriptions" USING btree ("user_id");