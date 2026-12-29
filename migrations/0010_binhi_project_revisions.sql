-- binhi:compatibility-reviewed: Additive version history for creative projects (founder-approved BGOAT-NEXT-01, slice G1). One new, empty table; no existing table, column or row changes. The unique index and the foreign key are on that new table only, which older builds never read or write, so they keep working against this schema (saves made by an older build are simply not in the history). Do not drop the table on rollback: saved versions would be lost. Production application still needs the release checklist and a backup, and is a separate founder approval.
CREATE TABLE IF NOT EXISTS "binhi_project_revisions" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"revision" integer NOT NULL,
	"document" jsonb NOT NULL,
	"schema_version" integer NOT NULL,
	"kind" text NOT NULL,
	"restored_from" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "binhi_project_revisions" ADD CONSTRAINT "binhi_project_revisions_project_id_binhi_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."binhi_projects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "binhi_project_revisions_project_rev_idx" ON "binhi_project_revisions" USING btree ("project_id","revision");