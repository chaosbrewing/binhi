-- binhi:compatibility-reviewed: Additive billing events table (Task 6). It creates one new, empty table, binhi_billing_events, that no older build reads or writes; no existing table, column, row or insert changes. The only constraint is a unique index on the provider event id, on that new table only, so older builds, which never insert into it, cannot be rejected by it. The table holds the provider's event id, its type and two times: no account id, no card data, no raw body. Older builds keep working against this schema; on an application rollback leave the table in place (dropping it would lose the record of which events were already applied, and a repeated delivery could then be applied twice). Production application still needs the release checklist and a backup, and is a separate founder approval.
CREATE TABLE IF NOT EXISTS "binhi_billing_events" (
	"id" text PRIMARY KEY NOT NULL,
	"provider_event_id" text NOT NULL,
	"type" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "binhi_billing_events_provider_event_idx" ON "binhi_billing_events" USING btree ("provider_event_id");