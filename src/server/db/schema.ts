import { pgTable, text, timestamp, integer, jsonb, index, uniqueIndex, customType, boolean, date } from "drizzle-orm/pg-core";

/**
 * BINHI persistence. Every table is prefixed `binhi_` so the schema can live
 * in a shared Postgres without colliding with anything else, and ownership
 * is explicit on every row that a user can reach.
 */

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

export const users = pgTable(
  "binhi_users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    passwordEnabled: boolean("password_enabled").notNull().default(true),
    displayName: text("display_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    /** When the account accepted the terms version below (Task 7). Null: never accepted (every account before the legal pages existed). */
    termsAcceptedAt: timestamp("terms_accepted_at", { withTimezone: true }),
    /** The BINHI_TERMS_VERSION the account accepted. The terms are required again whenever this differs from the current version. */
    termsVersion: text("terms_version"),
    /**
     * When the purge for deleted accounts removed this account's content (Task 7). The row itself is kept, anonymised, only
     * while billing records that point at it are kept (KEEP_BILLING_RECORDS); otherwise the purge deletes the row.
     */
    purgedAt: timestamp("purged_at", { withTimezone: true }),
    /**
     * When BINHI knew the account's email belongs to its owner (decision D-W9: no payment without it). Set when the
     * account is created through Google or Apple with the provider's verified email, or when a sign-in with the same
     * verified email is linked. Null: not verified, which is every password account until mail verification exists.
     */
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  },
  (t) => ({ emailIdx: uniqueIndex("binhi_users_email_idx").on(t.email) }),
);

export const sessions = pgTable(
  "binhi_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    userAgent: text("user_agent"),
  },
  (t) => ({ tokenIdx: uniqueIndex("binhi_sessions_token_idx").on(t.tokenHash), userIdx: index("binhi_sessions_user_idx").on(t.userId) }),
);

export const sites = pgTable(
  "binhi_sites",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Public slug under /s/<slug>/. Unique across BINHI. */
    slug: text("slug").notNull(),
    templateId: text("template_id").notNull(),
    /** Template Library provenance: which shared template (and version) this site was created from. Null for sites not made from a library template. */
    sourceTemplateId: text("source_template_id"),
    sourceTemplateVersion: integer("source_template_version"),
    /** Current draft document (canonical). */
    document: jsonb("document").notNull(),
    /** Monotonic draft revision; every applied batch increments it. */
    revision: integer("revision").notNull().default(0),
    schemaVersion: integer("schema_version").notNull().default(1),
    /** Id of the publication currently live, if any. */
    livePublicationId: text("live_publication_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => ({ slugIdx: uniqueIndex("binhi_sites_slug_idx").on(t.slug), ownerIdx: index("binhi_sites_owner_idx").on(t.ownerId) }),
);

export const siteRevisions = pgTable(
  "binhi_site_revisions",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    document: jsonb("document").notNull(),
    /** Why this revision exists: autosave, restore, publish, template. */
    kind: text("kind").notNull(),
    label: text("label"),
    /** Operation types applied in this batch, for the history list. */
    summary: jsonb("summary").notNull().default([]),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ siteRevIdx: uniqueIndex("binhi_site_revisions_site_rev_idx").on(t.siteId, t.revision) }),
);

/** Idempotency for autosave batches: a retried batch is acknowledged, never re-applied. */
export const opBatches = pgTable(
  "binhi_op_batches",
  {
    siteId: text("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    batchId: text("batch_id").notNull(),
    resultRevision: integer("result_revision").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ pk: uniqueIndex("binhi_op_batches_pk").on(t.siteId, t.batchId) }),
);

export const assets = pgTable(
  "binhi_assets",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    siteId: text("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    width: integer("width"),
    height: integer("height"),
    alt: text("alt").notNull().default(""),
    folder: text("folder").notNull().default(""),
    /** Storage adapter that holds the bytes and its key. */
    storage: text("storage").notNull(),
    storageKey: text("storage_key").notNull(),
    sha256: text("sha256").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => ({ siteIdx: index("binhi_assets_site_idx").on(t.siteId) }),
);

/** Durable bytes for the default "postgres" storage adapter. */
export const assetBlobs = pgTable("binhi_asset_blobs", {
  key: text("key").primaryKey(),
  data: bytea("data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const PUBLICATION_STATES = ["pending", "building", "deploying", "live", "failed", "unpublished", "superseded"] as const;
export type PublicationState = (typeof PUBLICATION_STATES)[number];

export const publications = pgTable(
  "binhi_publications",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    /** Draft revision this publication was built from (immutable snapshot in siteRevisions). */
    revision: integer("revision").notNull(),
    revisionId: text("revision_id").notNull(),
    state: text("state").notNull().$type<PublicationState>(),
    adapter: text("adapter").notNull(),
    slug: text("slug").notNull(),
    url: text("url"),
    pageCount: integer("page_count").notNull().default(0),
    error: text("error"),
    requestedBy: text("requested_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => ({ siteIdx: index("binhi_publications_site_idx").on(t.siteId) }),
);

export const publishedPages = pgTable(
  "binhi_published_pages",
  {
    publicationId: text("publication_id").notNull().references(() => publications.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    pageId: text("page_id").notNull(),
    html: text("html").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ pk: uniqueIndex("binhi_published_pages_pk").on(t.publicationId, t.path) }),
);

export const formSubmissions = pgTable(
  "binhi_form_submissions",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    formNodeId: text("form_node_id").notNull(),
    pagePath: text("page_path").notNull(),
    fields: jsonb("fields").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (t) => ({ siteIdx: index("binhi_form_submissions_site_idx").on(t.siteId) }),
);

export const auditLog = pgTable(
  "binhi_audit_log",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id"),
    siteId: text("site_id"),
    action: text("action").notNull(),
    details: jsonb("details").notNull().default({}),
    ip: text("ip"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ siteIdx: index("binhi_audit_site_idx").on(t.siteId) }),
);

/* ------------------------------------------------------------------ Phase 1: creative studio */

/** Account-level, private media library shared by the photo editor, design studio and brand kits. */
export const libraryAssets = pgTable(
  "binhi_library_assets",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    alt: text("alt").notNull().default(""),
    tags: text("tags").notNull().default(""),
    /** Why the file exists: "upload" (chosen by the owner) or "photo-original" (saved with a photo project). */
    origin: text("origin").notNull().default("upload"),
    storage: text("storage").notNull(),
    storageKey: text("storage_key").notNull(),
    sha256: text("sha256").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => ({ ownerIdx: index("binhi_library_assets_owner_idx").on(t.ownerId) }),
);

export const PROJECT_KINDS_DB = ["photo", "design", "design-template"] as const;

/** Creative projects with a per-kind document. Website projects remain in binhi_sites. */
export const projects = pgTable(
  "binhi_projects",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().$type<(typeof PROJECT_KINDS_DB)[number]>(),
    name: text("name").notNull(),
    document: jsonb("document").notNull(),
    schemaVersion: integer("schema_version").notNull().default(1),
    /** Optimistic concurrency: clients send the revision they loaded; a mismatch is a 409. */
    revision: integer("revision").notNull().default(0),
    /** Template Library provenance: `tpl.*` for a shared template, `personal:<project id>` for one of the owner's own. Null otherwise. */
    sourceTemplateId: text("source_template_id"),
    sourceTemplateVersion: integer("source_template_version"),
    /** Personal-template details; used only by `design-template` projects and never part of the document or its revision. */
    description: text("description"),
    category: text("category"),
    tags: jsonb("tags").$type<string[]>(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => ({ ownerIdx: index("binhi_projects_owner_idx").on(t.ownerId) }),
);

/**
 * Saved versions of creative projects (designs, photos, personal templates), so an owner can go back.
 * The newest row always holds the document the project has now; rapid autosaves share one row
 * (see src/server/creative/projectRevisions.ts). Rows go with the project.
 */
export const projectRevisions = pgTable(
  "binhi_project_revisions",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    document: jsonb("document").notNull(),
    schemaVersion: integer("schema_version").notNull(),
    /** Why this version exists: create, baseline (the state before history began), save, restore. */
    kind: text("kind").notNull().$type<ProjectRevisionKind>(),
    /** For a restore: the revision whose content came back. */
    restoredFrom: integer("restored_from"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ projectRevIdx: uniqueIndex("binhi_project_revisions_project_rev_idx").on(t.projectId, t.revision) }),
);
export type ProjectRevisionKind = "create" | "baseline" | "save" | "restore";

/** Which projects reference which library assets; recomputed on every project save. */
export const assetUsages = pgTable(
  "binhi_asset_usages",
  {
    assetId: text("asset_id").notNull().references(() => libraryAssets.id, { onDelete: "cascade" }),
    projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ pk: uniqueIndex("binhi_asset_usages_pk").on(t.assetId, t.projectId), projectIdx: index("binhi_asset_usages_project_idx").on(t.projectId) }),
);

/** A person's favorite shared templates. Explicit, owner-only, removed with the account. Browsing and recents are not stored. */
export const templateFavorites = pgTable(
  "binhi_template_favorites",
  {
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    templateId: text("template_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ pk: uniqueIndex("binhi_template_favorites_pk").on(t.userId, t.templateId) }),
);

export const brandKits = pgTable(
  "binhi_brand_kits",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    document: jsonb("document").notNull(),
    schemaVersion: integer("schema_version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => ({ ownerIdx: index("binhi_brand_kits_owner_idx").on(t.ownerId) }),
);

/** External identities map to immutable BINHI users; never use provider email as an identity key. */
export const authIdentities = pgTable("binhi_auth_identities", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  issuer: text("issuer").notNull(),
  subject: text("subject").notNull(),
  email: text("email"),
  /** Apple consent revocation only; AES-GCM ciphertext, never a private key or plaintext token. */
  revocationCiphertext: text("revocation_ciphertext"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => ({
  identity: uniqueIndex("binhi_auth_identity_subject_idx").on(t.issuer, t.subject),
  userIssuer: uniqueIndex("binhi_auth_identity_user_issuer_idx").on(t.userId, t.issuer),
}));

export const oauthTransactions = pgTable("binhi_oauth_transactions", {
  stateHash: text("state_hash").primaryKey(),
  bindingHash: text("binding_hash").notNull(),
  provider: text("provider").notNull(),
  intent: text("intent").notNull(),
  nonceHash: text("nonce_hash").notNull(),
  verifierCiphertext: text("verifier_ciphertext"),
  userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
  sessionId: text("session_id").references(() => sessions.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => ({ expiry: index("binhi_oauth_transactions_expiry_idx").on(t.expiresAt) }));

export const authGrants = pgTable("binhi_auth_grants", {
  tokenHash: text("token_hash").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  sessionId: text("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, t => ({ expiry: index("binhi_auth_grants_expiry_idx").on(t.expiresAt) }));

/**
 * One row per account that has (or had) a paid plan. Written only by the billing code
 * that handles verified provider events (a later change); this table holds no card data.
 * An account with no row is on legacy or free by its age (see src/core/plans.ts).
 */
export const subscriptions = pgTable(
  "binhi_subscriptions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** "plus" or "pro". Checked in code, not by the database, so a plan can be added without a migration. */
    plan: text("plan").notNull(),
    /** "active", "past_due" or "canceled". */
    status: text("status").notNull(),
    provider: text("provider"),
    providerCustomerId: text("provider_customer_id"),
    providerSubscriptionId: text("provider_subscription_id"),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    /** Set when the status first becomes past due, kept on repeated failures, cleared on payment. */
    pastDueSince: timestamp("past_due_since", { withTimezone: true }),
    /** Time of the newest provider event applied, so older events that arrive late are ignored. */
    lastEventAt: timestamp("last_event_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ userIdx: uniqueIndex("binhi_subscriptions_user_idx").on(t.userId) }),
);

/**
 * One row per AI draft (Task 5). It holds counts and ids only: never the
 * sentence, the model's answers or the drafted document. A row counts against
 * the daily allowance and the group cap from the moment it is inserted.
 */
export const aiUsage = pgTable(
  "binhi_ai_usage",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** "free" or "paid": which shared daily cap the draft counts against. */
    aiGroup: text("ai_group").notNull(),
    /** The UTC day the draft was reserved on. */
    day: date("day", { mode: "string" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** "reserved" while the draft runs, then "ok", "failed" or "cancelled". */
    outcome: text("outcome").notNull().default("reserved"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    projectId: text("project_id"),
  },
  (t) => ({
    userDayIdx: index("binhi_ai_usage_user_day_idx").on(t.userId, t.day),
    groupDayIdx: index("binhi_ai_usage_group_day_idx").on(t.aiGroup, t.day),
  }),
);

/**
 * One row per billing event received from the provider (Task 6). It exists so that the same event delivered twice
 * is applied once: the provider's event id is unique. It holds no account id, no card data and no raw body.
 * `processed_at` is set only when the event changed a subscription; an event that was stale, or for an unknown or
 * deleted account, is recorded as received and stays null.
 */
export const billingEvents = pgTable(
  "binhi_billing_events",
  {
    id: text("id").primaryKey(),
    providerEventId: text("provider_event_id").notNull(),
    type: text("type").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => ({ eventIdx: uniqueIndex("binhi_billing_events_provider_event_idx").on(t.providerEventId) }),
);
