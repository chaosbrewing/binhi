ALTER TABLE "binhi_users" ADD COLUMN "email_verified_at" timestamp with time zone;--> statement-breakpoint
-- Accounts already linked to Google or Apple with that provider's verified copy of the same email count as verified.
-- binhi_auth_identities.email holds an email only when the provider marked it verified (src/server/auth/oidc.ts).
UPDATE "binhi_users" u SET "email_verified_at" = now() WHERE u."email_verified_at" IS NULL AND u."deleted_at" IS NULL AND EXISTS (SELECT 1 FROM "binhi_auth_identities" i WHERE i."user_id" = u."id" AND i."email" = u."email");
