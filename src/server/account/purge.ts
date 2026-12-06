import { and, eq, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";
import type { Db } from "../db/client.js";
import {
  aiUsage,
  assets,
  auditLog,
  authGrants,
  authIdentities,
  brandKits,
  libraryAssets,
  oauthTransactions,
  projects,
  sessions,
  sites,
  subscriptions,
  templateFavorites,
  users,
} from "../db/schema.js";
import { PostgresBlobStorage, type ObjectStorage } from "../assets/storage.js";
import { newId } from "../../core/ids.js";

/**
 * Billing records are kept when an account is purged. Which ones, and for how long, is counsel's call under D-W6; until
 * that decision this stays true and the purge keeps every row of the tables below.
 */
export const KEEP_BILLING_RECORDS = true;

/** Tables that hold billing records for an account, kept while KEEP_BILLING_RECORDS is true. Each has a `user_id` column. */
export const KEPT_BILLING_TABLES = ["binhi_subscriptions"] as const;

/**
 * Every column of a BINHI table that holds an account id, apart from the kept billing tables, and how the purge clears it.
 * "direct": the purge deletes the account's rows from that table. "with site": the rows belong to one of the account's
 * websites and go when the website row is deleted (the foreign key cascades). tests/integration/purge.test.ts compares this
 * list with the database catalogue, so a table added later with an account column fails the test until it is handled here.
 */
export const PURGED_TABLES: readonly { table: string; column: string; how: "direct" | "with site" }[] = [
  { table: "binhi_ai_usage", column: "user_id", how: "direct" },
  { table: "binhi_assets", column: "owner_id", how: "direct" },
  { table: "binhi_audit_log", column: "actor_id", how: "direct" },
  { table: "binhi_auth_grants", column: "user_id", how: "direct" },
  { table: "binhi_auth_identities", column: "user_id", how: "direct" },
  { table: "binhi_brand_kits", column: "owner_id", how: "direct" },
  { table: "binhi_library_assets", column: "owner_id", how: "direct" },
  { table: "binhi_oauth_transactions", column: "user_id", how: "direct" },
  { table: "binhi_projects", column: "owner_id", how: "direct" },
  { table: "binhi_publications", column: "requested_by", how: "with site" },
  { table: "binhi_sessions", column: "user_id", how: "direct" },
  { table: "binhi_site_revisions", column: "created_by", how: "with site" },
  { table: "binhi_sites", column: "owner_id", how: "direct" },
  { table: "binhi_template_favorites", column: "user_id", how: "direct" },
];

const DAY_MS = 24 * 60 * 60 * 1000;

export interface PurgeOptions {
  /** Accounts whose deletion is strictly older than this many whole days are purged. 1 or more. */
  olderThanDays: number;
  /** The time to measure from (tests); the real clock otherwise. */
  now?: Date;
  /** Where uploaded files live. Defaults to the PostgreSQL blob store, BINHI's default; the script passes the configured one. */
  storage?: ObjectStorage;
}

/**
 * Removes, for every account deleted more than `olderThanDays` ago and not purged yet, every row and uploaded file that
 * belongs to it: websites (with their revisions, publications, published pages, form answers and media), projects, library
 * files, brand kits, favourites, AI usage counts, sessions, sign-in identities and grants, and its activity record.
 *
 * Billing records are kept (KEEP_BILLING_RECORDS). Their foreign key to the account row cascades on delete, so deleting the
 * row would delete them too. The purge therefore keeps the account row, already anonymised by the deletion, and marks it
 * `purged_at`, but only when a kept billing row points at it. An account with no billing record loses its row as well.
 *
 * Files are removed first, then the rows in one transaction per account; an account whose files are in another storage
 * than the one given is refused before anything is removed, so no file is left without its record. Running it again finds
 * nothing to do. Each purge adds one activity entry with the account id and nothing else.
 */
export async function purgeDeletedAccounts(db: Db, opts: PurgeOptions): Promise<{ accounts: number }> {
  if (!Number.isInteger(opts.olderThanDays) || opts.olderThanDays < 1) throw new Error("purgeDeletedAccounts: olderThanDays must be a whole number of days, 1 or more");
  const now = opts.now ?? new Date();
  const cutoff = new Date(now.getTime() - opts.olderThanDays * DAY_MS);
  const storage = opts.storage ?? new PostgresBlobStorage(db);

  const due = await db
    .select({ id: users.id })
    .from(users)
    .where(and(isNotNull(users.deletedAt), lt(users.deletedAt, cutoff), isNull(users.purgedAt)))
    .orderBy(users.deletedAt);

  let purged = 0;
  for (const { id } of due) {
    if (await purgeOne(db, storage, id, cutoff, now)) purged++;
  }
  return { accounts: purged };
}

async function purgeOne(db: Db, storage: ObjectStorage, userId: string, cutoff: Date, now: Date): Promise<boolean> {
  const ownSites = db.select({ id: sites.id }).from(sites).where(eq(sites.ownerId, userId));
  const files = [
    ...(await db.select({ storage: assets.storage, key: assets.storageKey }).from(assets).where(or(eq(assets.ownerId, userId), inArray(assets.siteId, ownSites)))),
    ...(await db.select({ storage: libraryAssets.storage, key: libraryAssets.storageKey }).from(libraryAssets).where(eq(libraryAssets.ownerId, userId))),
  ];
  const foreign = files.filter((f) => f.storage !== storage.name);
  if (foreign.length) {
    throw new Error(`purgeDeletedAccounts: an account has ${foreign.length} files in "${foreign[0]!.storage}" storage but the purge was given "${storage.name}" storage; nothing was purged for it`);
  }
  for (const f of files) await storage.delete(f.key);

  return db.transaction(async (tx) => {
    // Lock the account row and check again, so two runs at once purge it once.
    const [row] = await tx.select({ deletedAt: users.deletedAt, purgedAt: users.purgedAt }).from(users).where(eq(users.id, userId)).for("update");
    if (!row || !row.deletedAt || row.deletedAt >= cutoff || row.purgedAt) return false;

    await tx.delete(authGrants).where(eq(authGrants.userId, userId));
    await tx.delete(oauthTransactions).where(eq(oauthTransactions.userId, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.delete(authIdentities).where(eq(authIdentities.userId, userId));
    await tx.delete(aiUsage).where(eq(aiUsage.userId, userId));
    await tx.delete(templateFavorites).where(eq(templateFavorites.userId, userId));
    await tx.delete(brandKits).where(eq(brandKits.ownerId, userId));
    // Project and library rows take their asset-usage rows with them (cascade).
    await tx.delete(projects).where(eq(projects.ownerId, userId));
    await tx.delete(libraryAssets).where(eq(libraryAssets.ownerId, userId));
    await tx.delete(assets).where(eq(assets.ownerId, userId));
    // Website rows take their revisions, autosave batches, publications, published pages, form answers and media rows with them (cascade).
    await tx.delete(sites).where(eq(sites.ownerId, userId));
    await tx.delete(auditLog).where(eq(auditLog.actorId, userId));

    const keptBilling = KEEP_BILLING_RECORDS && (await tx.select({ id: subscriptions.id }).from(subscriptions).where(eq(subscriptions.userId, userId)).limit(1)).length > 0;
    if (keptBilling) {
      await tx
        .update(users)
        .set({ email: `deleted-${userId}@deleted.invalid`, passwordHash: "deleted", passwordEnabled: false, displayName: "Deleted account", purgedAt: now })
        .where(eq(users.id, userId));
    } else {
      // No kept billing row points here. (If KEEP_BILLING_RECORDS were ever false, the subscription row would go with the
      // account through its ON DELETE CASCADE; the purge never writes the subscription table itself, because the billing
      // service is its only writer, which tests/integration/billing.test.ts checks.)
      await tx.delete(users).where(eq(users.id, userId));
    }
    await tx.insert(auditLog).values({ id: newId("aud"), actorId: null, siteId: null, action: "account.purged", details: { account: userId, keptAccountRow: keptBilling }, ip: null });
    return true;
  });
}
