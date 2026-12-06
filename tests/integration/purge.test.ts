/**
 * Purge for deleted accounts (Task 7, step 6). Disposable test database only; every account here is synthetic.
 *
 * The decisive check reads the database catalogue, not a list kept in the code: every column of a BINHI table that is a
 * foreign key to binhi_users, plus every column whose name says it holds an account id, is searched for the purged
 * account. A table added later with such a column, and not handled by the purge, makes this test fail.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { BinhiApp } from "../../src/server/app.js";
import { aiUsage, auditLog, authGrants, authIdentities, oauthTransactions, subscriptions, users } from "../../src/server/db/schema.js";
import { newId } from "../../src/core/ids.js";
import { createBrandKitDocument, createDesignDocument } from "../../src/core/creative/index.js";
import { KEEP_BILLING_RECORDS, KEPT_BILLING_TABLES, PURGED_TABLES, purgeDeletedAccounts } from "../../src/server/account/purge.js";
import { api, createSite, signup, testApp, TEST_DATABASE_URL, TINY_PNG, type Session } from "../helpers.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const NOW = new Date("2026-12-07T12:00:00Z");
const DAY = 86_400_000;
/** Column names that hold an account id by convention, whether or not they carry a foreign key. */
const ID_COLUMN_NAMES = ["user_id", "owner_id", "actor_id", "created_by", "requested_by"];

let b: BinhiApp;

interface Made {
  session: Session;
  siteId: string;
  storageKeys: string[];
}

/** A full account made through the app: a site with media, a design project, a library file, a brand kit, a favourite, an AI usage row and a sign-in identity. */
async function makeAccount(label: string): Promise<Made> {
  const session = await signup(b.app, `${label}-${Math.random().toString(36).slice(2)}@example.com`);
  const site = await createSite(b.app, session, "blank", `${label} site`);
  const s = api(b.app, session);
  expect((await s.post(`/api/sites/${site.id}/assets`, TINY_PNG, { headers: { "content-type": "image/png", "x-binhi-filename": `${label}.png` } })).statusCode).toBe(200);
  expect((await s.post("/api/projects", { kind: "design", name: `${label} design`, document: createDesignDocument(400, 300) })).statusCode).toBe(200);
  expect((await s.post("/api/library", TINY_PNG, { headers: { "content-type": "image/png", "x-binhi-filename": `${label}-lib.png` } })).statusCode).toBe(200);
  expect((await s.post("/api/brand-kits", { name: `${label} kit`, document: createBrandKitDocument() })).statusCode).toBe(200);
  expect((await s.put("/api/template-library/favorites/tpl.design.quote-card")).statusCode).toBe(200);
  await b.db.insert(aiUsage).values({ id: newId("aiu"), userId: session.user.id, aiGroup: "free", day: "2026-11-01", outcome: "ok" });
  await b.db.insert(authIdentities).values({ id: newId("idn"), userId: session.user.id, provider: "google", issuer: "https://accounts.google.com", subject: `${label}-${session.user.id}` });
  const keys = await b.sql<{ key: string }[]>`select storage_key as key from binhi_assets where owner_id = ${session.user.id} union all select storage_key from binhi_library_assets where owner_id = ${session.user.id}`;
  return { session, siteId: site.id, storageKeys: keys.map((k) => k.key) };
}

/** Deletes the account through the app (the soft delete people get today), then sets its deletion time `daysAgo` before NOW. */
async function deleteAccount(m: Made, daysAgo: number) {
  const res = await api(b.app, m.session).del("/api/auth/account", { password: "correct horse battery" });
  expect(res.statusCode, res.body).toBe(200);
  await b.db.update(users).set({ deletedAt: new Date(NOW.getTime() - daysAgo * DAY) }).where(eq(users.id, m.session.user.id));
  // Rows the deletion does not remove today, left behind on purpose so the purge has to deal with them.
  const sess = await b.services.sessions.create(m.session.user.id, "leftover");
  const [row] = await b.sql<{ id: string }[]>`select id from binhi_sessions where user_id = ${m.session.user.id} limit 1`;
  await b.db.insert(authGrants).values({ tokenHash: `grant-${newId("g")}`, userId: m.session.user.id, sessionId: row!.id, expiresAt: new Date(NOW.getTime() + DAY) });
  await b.db.insert(oauthTransactions).values({ stateHash: `state-${newId("s")}`, bindingHash: "b", provider: "google", intent: "link", nonceHash: "n", userId: m.session.user.id, sessionId: row!.id, expiresAt: new Date(NOW.getTime() + DAY) });
  await b.db.insert(authIdentities).values({ id: newId("idn"), userId: m.session.user.id, provider: "apple", issuer: "https://appleid.apple.com", subject: `left-${m.session.user.id}` });
  return sess;
}

/** Every (table, column) that can hold an account id, read from the catalogue. */
async function accountColumns(): Promise<{ table: string; column: string }[]> {
  const rows = await b.sql<{ table: string; column: string }[]>`
    select c.table_name as "table", c.column_name as "column"
    from information_schema.columns c
    where c.table_schema = 'public' and c.table_name like 'binhi\\_%' and c.table_name <> 'binhi_users'
      and (
        c.column_name::text = any(${ID_COLUMN_NAMES}::text[])
        or exists (
          select 1
          from information_schema.key_column_usage k
          join information_schema.referential_constraints r on r.constraint_schema = k.constraint_schema and r.constraint_name = k.constraint_name
          join information_schema.constraint_column_usage u on u.constraint_schema = r.unique_constraint_schema and u.constraint_name = r.unique_constraint_name
          where k.table_schema = c.table_schema and k.table_name = c.table_name and k.column_name = c.column_name and u.table_name = 'binhi_users'
        )
      )
    order by 1, 2`;
  return rows.map((r) => ({ table: r.table, column: r.column }));
}

async function rowsFor(userId: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const { table, column } of await accountColumns()) {
    const [r] = await b.sql<{ n: number }[]>`select count(*)::int as n from ${b.sql(table)} where ${b.sql(column)} = ${userId}`;
    out[`${table}.${column}`] = r!.n;
  }
  return out;
}

async function blobsPresent(keys: string[]): Promise<number> {
  if (!keys.length) return 0;
  const [r] = await b.sql<{ n: number }[]>`select count(*)::int as n from binhi_asset_blobs where key = any(${keys})`;
  return r!.n;
}

/** Row counts of every BINHI table, to show a second run changes nothing. */
async function snapshot(): Promise<Record<string, number>> {
  const tables = await b.sql<{ t: string }[]>`select table_name as t from information_schema.tables where table_schema = 'public' and table_name like 'binhi\\_%' order by 1`;
  const out: Record<string, number> = {};
  for (const { t } of tables) out[t] = (await b.sql<{ n: number }[]>`select count(*)::int as n from ${b.sql(t)}`)[0]!.n;
  return out;
}

describe("purge for deleted accounts", () => {
  beforeAll(async () => {
    b = await testApp();
  });
  afterAll(async () => b.close());
  beforeEach(async () => {
    await b.sql`truncate binhi_users, binhi_sessions, binhi_sites, binhi_assets, binhi_asset_blobs, binhi_audit_log, binhi_projects, binhi_library_assets, binhi_brand_kits, binhi_subscriptions, binhi_ai_usage cascade`;
  });

  it("keeps billing records (KEEP_BILLING_RECORDS) and names exactly the tables the catalogue says reference accounts", async () => {
    expect(KEEP_BILLING_RECORDS).toBe(true);
    expect([...KEPT_BILLING_TABLES]).toEqual(["binhi_subscriptions"]);
    const handled = new Set([...PURGED_TABLES.map((t) => `${t.table}.${t.column}`), ...KEPT_BILLING_TABLES.map((t) => `${t}.user_id`)]);
    const fkColumns = (await accountColumns()).map((c) => `${c.table}.${c.column}`);
    // Every account column in the database is either purged or a kept billing column. A new table that is neither fails here.
    expect(fkColumns.filter((c) => !handled.has(c))).toEqual([]);
  });

  it("purges an account deleted 31 days ago with olderThanDays 30 and leaves one deleted 29 days ago", async () => {
    const old = await makeAccount("old");
    const recent = await makeAccount("recent");
    await deleteAccount(old, 31);
    await deleteAccount(recent, 29);
    const recentBefore = await rowsFor(recent.session.user.id);
    // Deleting an account already removes its library files today; its website media files stay until the purge.
    const recentBlobs = await blobsPresent(recent.storageKeys);
    expect(recentBlobs).toBeGreaterThan(0);
    expect(await blobsPresent(old.storageKeys)).toBeGreaterThan(0);

    expect(await purgeDeletedAccounts(b.db, { olderThanDays: 30, now: NOW })).toEqual({ accounts: 1 });

    // The 31-day account: no row in any account column, no file, no user row (it had no billing record).
    expect(Object.entries(await rowsFor(old.session.user.id)).filter(([, n]) => n > 0)).toEqual([]);
    expect(await b.db.select().from(users).where(eq(users.id, old.session.user.id))).toHaveLength(0);
    expect(await blobsPresent(old.storageKeys)).toBe(0);
    const [siteLeft] = await b.sql<{ n: number }[]>`select (select count(*) from binhi_sites where id = ${old.siteId}) + (select count(*) from binhi_site_revisions where site_id = ${old.siteId}) + (select count(*) from binhi_publications where site_id = ${old.siteId}) as n`;
    expect(Number(siteLeft!.n)).toBe(0);

    // The 29-day account is exactly as it was, files included.
    expect(await rowsFor(recent.session.user.id)).toEqual(recentBefore);
    expect(await blobsPresent(recent.storageKeys)).toBe(recentBlobs);
    expect((await b.db.select().from(users).where(eq(users.id, recent.session.user.id)))[0]!.purgedAt).toBeNull();
  });

  it("keeps the billing record and an anonymised account row it points to, and removes everything else", async () => {
    const paid = await makeAccount("paid");
    await b.db.insert(subscriptions).values({ id: newId("sub"), userId: paid.session.user.id, plan: "plus", status: "canceled", provider: null, providerCustomerId: "cus_test", providerSubscriptionId: null });
    await deleteAccount(paid, 40);

    expect(await purgeDeletedAccounts(b.db, { olderThanDays: 30, now: NOW })).toEqual({ accounts: 1 });

    const left = Object.entries(await rowsFor(paid.session.user.id)).filter(([, n]) => n > 0);
    // Only the kept billing table still names the account.
    expect(left).toEqual([["binhi_subscriptions.user_id", 1]]);
    const [row] = await b.db.select().from(users).where(eq(users.id, paid.session.user.id));
    expect(row).toMatchObject({ email: `deleted-${paid.session.user.id}@deleted.invalid`, passwordHash: "deleted", passwordEnabled: false, displayName: "Deleted account" });
    expect(row!.purgedAt?.getTime()).toBe(NOW.getTime());
    expect(await blobsPresent(paid.storageKeys)).toBe(0);
    const [sub] = await b.db.select().from(subscriptions).where(eq(subscriptions.userId, paid.session.user.id));
    expect(sub).toMatchObject({ plan: "plus", status: "canceled", providerCustomerId: "cus_test" });
  });

  it("leaves another user's content and files untouched, and a second run changes nothing", async () => {
    const gone = await makeAccount("gone");
    const paid = await makeAccount("paid2");
    const keep = await makeAccount("keep");
    await b.db.insert(subscriptions).values({ id: newId("sub"), userId: paid.session.user.id, plan: "pro", status: "canceled" });
    await deleteAccount(gone, 60);
    await deleteAccount(paid, 60);
    const keepBefore = await rowsFor(keep.session.user.id);

    expect(await purgeDeletedAccounts(b.db, { olderThanDays: 30, now: NOW })).toEqual({ accounts: 2 });
    expect(await rowsFor(keep.session.user.id)).toEqual(keepBefore);
    expect(await blobsPresent(keep.storageKeys)).toBe(keep.storageKeys.length);
    expect((await api(b.app, keep.session).get(`/api/sites/${keep.siteId}`)).statusCode).toBe(200);

    const after = await snapshot();
    expect(await purgeDeletedAccounts(b.db, { olderThanDays: 30, now: NOW })).toEqual({ accounts: 0 });
    expect(await purgeDeletedAccounts(b.db, { olderThanDays: 30, now: new Date(NOW.getTime() + 365 * DAY) })).toEqual({ accounts: 0 });
    expect(await snapshot()).toEqual(after);
  });

  it("records each purge in the activity record without personal details, and never touches an account that was not deleted", async () => {
    const live = await makeAccount("live");
    const gone = await makeAccount("gone2");
    await deleteAccount(gone, 31);
    const liveBefore = await rowsFor(live.session.user.id);
    await purgeDeletedAccounts(b.db, { olderThanDays: 30, now: NOW });
    expect(await rowsFor(live.session.user.id)).toEqual(liveBefore);
    const entries = await b.db.select().from(auditLog).where(eq(auditLog.action, "account.purged"));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actorId: null, siteId: null, ip: null, details: { account: gone.session.user.id, keptAccountRow: false } });
  });

  it("refuses an olderThanDays that is not a whole number of 1 or more, and purges nothing", async () => {
    const gone = await makeAccount("bad");
    await deleteAccount(gone, 400);
    for (const bad of [0, -1, 1.5, Number.NaN]) await expect(purgeDeletedAccounts(b.db, { olderThanDays: bad, now: NOW }), String(bad)).rejects.toThrow(/olderThanDays/);
    expect((await b.db.select().from(users).where(eq(users.id, gone.session.user.id)))[0]!.purgedAt).toBeNull();
  });

  it("purges nothing when an account's files live in a different storage than the one given, so no file is orphaned", async () => {
    const gone = await makeAccount("disk");
    await deleteAccount(gone, 31);
    await b.sql`update binhi_assets set storage = 'disk' where owner_id = ${gone.session.user.id}`;
    const blobs = await blobsPresent(gone.storageKeys);
    expect(blobs).toBeGreaterThan(0);
    await expect(purgeDeletedAccounts(b.db, { olderThanDays: 30, now: NOW })).rejects.toThrow(/storage/);
    expect((await b.db.select().from(users).where(eq(users.id, gone.session.user.id)))).toHaveLength(1);
    expect(await blobsPresent(gone.storageKeys)).toBe(blobs);
  });

  it("the script does nothing while BINHI_PURGE_AFTER_DAYS is unset, and purges with it set", async () => {
    const gone = await makeAccount("script");
    await deleteAccount(gone, 31);
    const env = { ...process.env, BINHI_DATABASE_URL: TEST_DATABASE_URL, BINHI_SESSION_SECRET: "test-secret-test-secret-test-secret", BINHI_PUBLIC_URL: "https://binhi.test", NODE_ENV: "test", BINHI_PURGE_AFTER_DAYS: "" };
    const run = (extra: Record<string, string>) => spawnSync(process.execPath, ["--import", "tsx", "scripts/purge-deleted.mjs"], { cwd: root, env: { ...env, ...extra }, encoding: "utf8", timeout: 60_000 });
    const unset = run({});
    expect(unset.status, unset.stderr).toBe(0);
    expect(unset.stdout).toMatch(/BINHI_PURGE_AFTER_DAYS is not set; nothing was purged/);
    expect((await b.db.select().from(users).where(eq(users.id, gone.session.user.id)))).toHaveLength(1);
    // The script measures from the real clock: the account above was deleted 31 days before NOW, which is in the past or present.
    await b.db.update(users).set({ deletedAt: new Date(Date.now() - 31 * DAY) }).where(eq(users.id, gone.session.user.id));
    const set = run({ BINHI_PURGE_AFTER_DAYS: "30" });
    expect(set.status, set.stderr).toBe(0);
    expect(set.stdout).toMatch(/Purged 1 deleted account/);
    expect((await b.db.select().from(users).where(eq(users.id, gone.session.user.id)))).toHaveLength(0);
    expect(await blobsPresent(gone.storageKeys)).toBe(0);
  });
});

/**
 * The script says which database it is about to purge (host and name, never the user or the password), before it
 * purges, so a wrong BINHI_DATABASE_URL (or a DATABASE_URL that BINHI_DATABASE_URL does not override) is seen in time.
 */
describe("scripts/purge-deleted.mjs names its target before it purges", () => {
  const scriptEnv = (url: string, extra: Record<string, string> = {}) => ({
    ...process.env,
    BINHI_DATABASE_URL: url,
    BINHI_SESSION_SECRET: "test-secret-test-secret-test-secret",
    BINHI_PUBLIC_URL: "https://binhi.test",
    NODE_ENV: "test",
    BINHI_PURGE_AFTER_DAYS: "30",
    ...extra,
  });
  const run = (env: NodeJS.ProcessEnv) => spawnSync(process.execPath, ["--import", "tsx", "scripts/purge-deleted.mjs"], { cwd: root, env, encoding: "utf8", timeout: 60_000 });

  it("prints the host and database name, and never the user or the password", () => {
    // Nothing listens on port 1: the script prints its target, then fails to connect. No database is touched.
    const r = run(scriptEnv("postgres://marker_user:PW-MARKER-xyz@127.0.0.1:1/binhi_marker_test"));
    const all = `${r.stdout}\n${r.stderr}`;
    expect(r.stdout).toContain("Target database: host 127.0.0.1:1, name binhi_marker_test");
    expect(all).not.toContain("marker_user");
    expect(all).not.toContain("PW-MARKER-xyz");
    expect(r.status).not.toBe(0);
  });

  it("prints the target before the purge result, for the real (disposable) test database", () => {
    const target = new URL(TEST_DATABASE_URL);
    const r = run(scriptEnv(TEST_DATABASE_URL));
    expect(r.status, r.stderr).toBe(0);
    const named = r.stdout.indexOf(`Target database: host ${target.hostname}${target.port ? `:${target.port}` : ""}, name ${decodeURIComponent(target.pathname.slice(1))}`);
    const purged = r.stdout.indexOf("deleted account");
    expect(named).toBeGreaterThanOrEqual(0);
    expect(purged).toBeGreaterThan(named);
    if (target.password) expect(r.stdout).not.toContain(decodeURIComponent(target.password));
  });

  it("uses BINHI_DATABASE_URL over DATABASE_URL, and the target line shows the one that wins", () => {
    const r = run(scriptEnv("postgres://u:p@127.0.0.1:1/binhi_winner_test", { DATABASE_URL: "postgres://u:p@127.0.0.1:2/binhi_loser_test" }));
    expect(r.stdout).toContain("name binhi_winner_test");
    expect(r.stdout).not.toContain("binhi_loser_test");
  });

  it("does not print a target when nothing will be purged (the purge is off)", () => {
    const r = run(scriptEnv("postgres://u:p@127.0.0.1:1/binhi_marker_test", { BINHI_PURGE_AFTER_DAYS: "" }));
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("nothing was purged");
    expect(r.stdout).not.toContain("Target database");
  });
});
