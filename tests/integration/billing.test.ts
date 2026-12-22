/**
 * Billing (Task 6): applying provider events (review focus 2), then the webhook, checkout and portal routes,
 * then account deletion. Disposable test database only. The provider is the fake one; nothing leaves this machine.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { Writable } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { BinhiApp } from "../../src/server/app.js";
import { createDb } from "../../src/server/db/client.js";
import { billingEvents, subscriptions, users } from "../../src/server/db/schema.js";
import { newId } from "../../src/core/ids.js";
import { PAST_DUE_GRACE_MS, PLAN_DISPLAY, TAX_ADDED_AT_CHECKOUT, type PaidPlanId, type PlanDisplayTable } from "../../src/core/plans.js";
import { SESSION_COOKIE } from "../../src/server/auth/session.js";
import { EMAIL_NOT_VERIFIED, WEBHOOK_LIMIT, WEBHOOK_MAX_BYTES } from "../../src/server/billing/routes.js";
import { BillingService } from "../../src/server/billing/service.js";
import { EntitlementService } from "../../src/server/billing/entitlements.js";
import { FAKE_WEBHOOK_SECRET as FAKE_SECRET, FakeProvider } from "../../src/server/billing/fake.js";
import type { NormalizedEvent } from "../../src/server/billing/provider.js";
import { api, TEST_DATABASE_URL, testApp, type Session } from "../helpers.js";

let b: BinhiApp;
const fake = new FakeProvider();
const T = (minutes: number) => new Date(Date.parse("2026-12-07T10:00:00Z") + minutes * 60_000);

async function makeUser(): Promise<string> {
  const id = newId("usr");
  await b.db.insert(users).values({ id, email: `${id}@example.com`, passwordHash: "not-a-real-hash", displayName: "Tester" });
  return id;
}
const ev = (type: NormalizedEvent["type"], userId: string, minutes: number, extra: Partial<NormalizedEvent> = {}) => fake.event(type, { userId, occurredAt: T(minutes), ...extra });
const rowFor = async (userId: string) => (await b.db.select().from(subscriptions).where(eqUser(userId)))[0];

const eqUser = (userId: string) => eq(subscriptions.userId, userId);
const eventRows = () => b.db.select().from(billingEvents);

/** `n` clients with one connection each, already connected, so calls run in separate sessions at the same time, as separate server processes would. */
async function separateConnections(n: number) {
  const clients = Array.from({ length: n }, () => {
    const c = createDb(TEST_DATABASE_URL);
    return { ...c, service: new BillingService(c.db, fake) };
  });
  await Promise.all(clients.map((c) => c.sql`select 1`));
  return { clients, close: () => Promise.all(clients.map((c) => c.sql.end())) };
}

/** Starts every call in the same tick, after all of them are ready. */
async function together<T>(calls: (() => Promise<T>)[]): Promise<T[]> {
  let go!: () => void;
  const gate = new Promise<void>((r) => (go = r));
  const running = calls.map(async (call) => {
    await gate;
    return call();
  });
  go();
  return Promise.all(running);
}

describe("applying provider events (review focus 2)", () => {
  let svc: BillingService;
  beforeAll(async () => {
    b = await testApp();
    svc = new BillingService(b.db, fake);
  });
  afterAll(async () => b.close());
  beforeEach(async () => {
    await b.sql`truncate binhi_subscriptions, binhi_billing_events`;
  });

  it("applies an event once: the same event twice is applied, then a duplicate, with one subscription row and one event row", async () => {
    const userId = await makeUser();
    const e = ev("subscription.updated", userId, 0, { plan: "pro", cancelAtPeriodEnd: true, periodEnd: T(60 * 24 * 30) });
    expect(await svc.applyEvent(e)).toBe("applied");
    expect(await svc.applyEvent(e)).toBe("duplicate");
    expect(await svc.applyEvent({ ...e })).toBe("duplicate");
    const rows = await b.db.select().from(subscriptions);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId, plan: "pro", status: "active", provider: "fake", providerCustomerId: e.providerCustomerId, providerSubscriptionId: e.providerSubscriptionId, cancelAtPeriodEnd: true, pastDueSince: null });
    expect(rows[0]!.currentPeriodEnd!.getTime()).toBe(e.periodEnd!.getTime());
    expect(rows[0]!.lastEventAt!.getTime()).toBe(e.occurredAt.getTime());
    const events = await eventRows();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ providerEventId: e.id, type: "subscription.updated" });
    expect(events[0]!.processedAt).toBeInstanceOf(Date);
    expect(events[0]!.receivedAt).toBeInstanceOf(Date);
  });

  it("keeps no account id, card data or body in the events table", async () => {
    const cols = await b.sql`select column_name from information_schema.columns where table_name = 'binhi_billing_events' order by column_name`;
    expect(cols.map((c) => c.column_name)).toEqual(["id", "processed_at", "provider_event_id", "received_at", "type"]);
  });

  it("ignores an older event that arrives after a newer one, and changes nothing", async () => {
    const userId = await makeUser();
    await svc.applyEvent(ev("subscription.updated", userId, 10, { plan: "pro" }));
    const before = await rowFor(userId);
    const late = ev("subscription.canceled", userId, 5, { plan: "plus" });
    expect(await svc.applyEvent(late)).toBe("stale");
    const after = await rowFor(userId);
    expect(after).toEqual(before);
    expect(after).toMatchObject({ plan: "pro", status: "active" });
    // The late event was still seen: it is recorded, but not marked as having changed anything.
    const seen = (await eventRows()).find((r) => r.providerEventId === late.id);
    expect(seen).toMatchObject({ type: "subscription.canceled", processedAt: null });
  });

  it("counts an event at exactly the time of the last one as stale: only a strictly later time is applied", async () => {
    const userId = await makeUser();
    await svc.applyEvent(ev("subscription.updated", userId, 10, { plan: "plus" }));
    expect(await svc.applyEvent(ev("subscription.updated", userId, 10, { plan: "pro" }))).toBe("stale");
    expect((await rowFor(userId))!.plan).toBe("plus");
    expect(await svc.applyEvent({ ...ev("subscription.updated", userId, 10, { plan: "pro" }), occurredAt: new Date(T(10).getTime() + 1) })).toBe("applied");
    expect((await rowFor(userId))!.plan).toBe("pro");
  });

  it("sets past_due_since once on the first failed payment and keeps it on later failures", async () => {
    const userId = await makeUser();
    await svc.applyEvent(ev("subscription.updated", userId, 0));
    expect((await rowFor(userId))!.pastDueSince).toBeNull();
    expect(await svc.applyEvent(ev("payment.failed", userId, 10))).toBe("applied");
    expect((await rowFor(userId))!).toMatchObject({ status: "past_due" });
    expect((await rowFor(userId))!.pastDueSince!.getTime()).toBe(T(10).getTime());
    expect(await svc.applyEvent(ev("payment.failed", userId, 20))).toBe("applied");
    expect(await svc.applyEvent(ev("payment.failed", userId, 30))).toBe("applied");
    const row = (await rowFor(userId))!;
    expect(row.status).toBe("past_due");
    expect(row.pastDueSince!.getTime()).toBe(T(10).getTime());
    expect(row.lastEventAt!.getTime()).toBe(T(30).getTime());
  });

  it("clears past_due_since when the payment succeeds, and a later failure starts a new one", async () => {
    const userId = await makeUser();
    await svc.applyEvent(ev("payment.failed", userId, 10));
    expect((await rowFor(userId))!.pastDueSince).not.toBeNull();
    await svc.applyEvent(ev("payment.succeeded", userId, 20));
    expect(await rowFor(userId)).toMatchObject({ status: "active", pastDueSince: null });
    await svc.applyEvent(ev("payment.failed", userId, 40));
    expect((await rowFor(userId))!.pastDueSince!.getTime()).toBe(T(40).getTime());
  });

  it("starts a new grace period after a cancellation and a later failure, rather than reusing an old one", async () => {
    const userId = await makeUser();
    await svc.applyEvent(ev("payment.failed", userId, 10));
    await svc.applyEvent(ev("subscription.canceled", userId, 20));
    expect((await rowFor(userId))!.status).toBe("canceled");
    await svc.applyEvent(ev("payment.failed", userId, 50));
    expect((await rowFor(userId))!.pastDueSince!.getTime()).toBe(T(50).getTime());
  });

  it("applies a cancellation: the plan stays on the row, the status is canceled", async () => {
    const userId = await makeUser();
    await svc.applyEvent(ev("subscription.updated", userId, 0, { plan: "pro" }));
    expect(await svc.applyEvent(ev("subscription.canceled", userId, 5, { plan: "pro" }))).toBe("applied");
    expect(await rowFor(userId)).toMatchObject({ plan: "pro", status: "canceled" });
  });

  it("drives the entitlement: a paid plan while active, kept through the grace period, gone after it", async () => {
    const userId = await makeUser();
    const at = (ms: number) => new EntitlementService(b.db, { plansEnforced: true, plansCutoff: new Date("2020-01-01T00:00:00Z") }, () => new Date(ms));
    await svc.applyEvent(ev("subscription.updated", userId, 0, { plan: "pro" }));
    expect((await at(T(1).getTime()).limitsFor(userId)).plan).toBe("pro");
    await svc.applyEvent(ev("payment.failed", userId, 10, { plan: "pro" }));
    expect((await at(T(10).getTime() + PAST_DUE_GRACE_MS - 1).limitsFor(userId)).plan).toBe("pro");
    expect((await at(T(10).getTime() + PAST_DUE_GRACE_MS).limitsFor(userId)).plan).toBe("free");
    await svc.applyEvent(ev("payment.succeeded", userId, 20, { plan: "pro" }));
    expect((await at(T(10).getTime() + PAST_DUE_GRACE_MS + 5).limitsFor(userId)).plan).toBe("pro");
  });

  it("answers unknown_user for an account that does not exist, and creates no subscription row", async () => {
    const e = ev("subscription.updated", "usr_does_not_exist", 0);
    expect(await svc.applyEvent(e)).toBe("unknown_user");
    expect(await b.db.select().from(subscriptions)).toHaveLength(0);
    // Recorded as received, not as applied; a repeat is then a duplicate.
    expect((await eventRows())[0]).toMatchObject({ providerEventId: e.id, processedAt: null });
    expect(await svc.applyEvent(e)).toBe("duplicate");
  });

  it("answers unknown_user for a deleted account and leaves its subscription row exactly as it was (billing records are kept)", async () => {
    const userId = await makeUser();
    await svc.applyEvent(ev("subscription.updated", userId, 0, { plan: "pro" }));
    const before = await rowFor(userId);
    await b.sql`update binhi_users set deleted_at = now(), email = ${`deleted-${userId}@deleted.invalid`} where id = ${userId}`;
    for (const type of ["payment.failed", "subscription.canceled", "subscription.updated", "payment.succeeded"] as const) {
      expect(await svc.applyEvent(ev(type, userId, 10))).toBe("unknown_user");
    }
    expect(await rowFor(userId)).toEqual(before);
    expect(await b.db.select().from(subscriptions)).toHaveLength(1);
  });

  it("does not store anything when applying fails: the event can be delivered again and is applied then", async () => {
    const userId = await makeUser();
    const good = ev("subscription.updated", userId, 0);
    const broken = { ...good, occurredAt: new Date(Number.NaN) };
    await expect(svc.applyEvent(broken)).rejects.toThrow();
    expect(await eventRows()).toHaveLength(0);
    expect(await b.db.select().from(subscriptions)).toHaveLength(0);
    expect(await svc.applyEvent(good)).toBe("applied");
  });

  it("waits for an account deletion that is in progress and then answers unknown_user (the check and the write see one account state)", async () => {
    const userId = await makeUser();
    const other = createDb(TEST_DATABASE_URL);
    try {
      await other.sql`select 1`;
      let release!: () => void;
      const hold = new Promise<void>((r) => (release = r));
      const deleting = other.sql.begin(async (tx) => {
        await tx`update binhi_users set deleted_at = now() where id = ${userId}`;
        await hold;
      });
      await new Promise((r) => setTimeout(r, 300));
      let settled = false;
      const applying = svc.applyEvent(ev("subscription.updated", userId, 0)).then((r) => ((settled = true), r));
      await new Promise((r) => setTimeout(r, 500));
      const waited = !settled;
      release(); // release before asserting, so a failure here cannot leave the deleting transaction open
      await deleting;
      expect(waited).toBe(true);
      expect(await applying).toBe("unknown_user");
      expect(await b.db.select().from(subscriptions)).toHaveLength(0);
    } finally {
      await other.sql.end();
    }
  });
});

describe("concurrent delivery (review focus 2)", () => {
  beforeAll(async () => {
    b = await testApp();
  });
  afterAll(async () => b.close());
  beforeEach(async () => {
    await b.sql`truncate binhi_subscriptions, binhi_billing_events`;
  });

  it("applies the same event id exactly once when 16 sessions deliver it at the same moment; the rest are duplicates", async () => {
    const userId = await makeUser();
    const e = ev("subscription.updated", userId, 0, { plan: "pro" });
    const { clients, close } = await separateConnections(16);
    try {
      const results = await together(clients.map((c) => () => c.service.applyEvent(e)));
      expect(results.filter((r) => r === "applied")).toHaveLength(1);
      expect(results.filter((r) => r === "duplicate")).toHaveLength(15);
    } finally {
      await close();
    }
    expect(await eventRows()).toHaveLength(1);
    expect(await b.db.select().from(subscriptions)).toHaveLength(1);
  });

  it("applies each of 4 event ids exactly once when 16 sessions deliver them together, with no cross-talk between ids", async () => {
    const ids = await Promise.all(Array.from({ length: 4 }, makeUser));
    const events = ids.map((id) => ev("payment.failed", id, 3));
    const { clients, close } = await separateConnections(16);
    try {
      const results = await together(clients.map((c, i) => () => c.service.applyEvent(events[i % 4]!)));
      expect(results.filter((r) => r === "applied")).toHaveLength(4);
      expect(results.filter((r) => r === "duplicate")).toHaveLength(12);
    } finally {
      await close();
    }
    expect(await eventRows()).toHaveLength(4);
    expect(await b.db.select().from(subscriptions)).toHaveLength(4);
  });

  it.each([
    ["older first", true],
    ["newer first", false],
  ])("ends with the newer state when two different events for one account arrive together (%s), over 25 accounts", async (_label, olderFirst) => {
    const ids = await Promise.all(Array.from({ length: 25 }, makeUser));
    const { clients, close } = await separateConnections(50);
    try {
      const calls = ids.flatMap((userId, i) => {
        const older = ev("subscription.updated", userId, 1, { plan: "plus", id: `older_${i}_${userId}` });
        const newer = ev("subscription.updated", userId, 2, { plan: "pro", id: `newer_${i}_${userId}` });
        const pair = [() => clients[2 * i]!.service.applyEvent(older), () => clients[2 * i + 1]!.service.applyEvent(newer)];
        return olderFirst ? pair : pair.reverse();
      });
      const results = await together(calls);
      // The newer event is never stale, so it is always applied; the older one is applied or stale depending on which arrived first.
      expect(results.filter((r) => r === "applied").length).toBeGreaterThanOrEqual(25);
      expect(results.every((r) => r === "applied" || r === "stale")).toBe(true);
    } finally {
      await close();
    }
    for (const userId of ids) {
      const row = (await rowFor(userId))!;
      expect(row.plan, userId).toBe("pro");
      expect(row.lastEventAt!.getTime()).toBe(T(2).getTime());
    }
  });

  it("ends with the newer state in both arrival orders when they are forced one after the other", async () => {
    for (const order of [["older", "newer"], ["newer", "older"]] as const) {
      const userId = await makeUser();
      const svc = new BillingService(b.db, fake);
      const events = { older: ev("payment.failed", userId, 1), newer: ev("payment.succeeded", userId, 2) };
      const results: string[] = [];
      for (const which of order) results.push(await svc.applyEvent(events[which]));
      expect(results).toEqual(order[0] === "older" ? ["applied", "applied"] : ["applied", "stale"]);
      expect(await rowFor(userId), order.join()).toMatchObject({ status: "active", pastDueSince: null });
    }
  });

  it("ends with the newest of ten events for one account, whatever order the ten sessions reach the database in", async () => {
    const userId = await makeUser();
    const events = Array.from({ length: 10 }, (_, i) => ev("subscription.updated", userId, i + 1, { plan: i % 2 ? "pro" : "plus" }));
    const { clients, close } = await separateConnections(10);
    try {
      const results = await together(clients.map((c, i) => () => c.service.applyEvent(events[(i * 7) % 10]!)));
      expect(results.every((r) => r === "applied" || r === "stale")).toBe(true);
      expect(results.filter((r) => r === "applied").length).toBeGreaterThanOrEqual(1);
    } finally {
      await close();
    }
    const row = (await rowFor(userId))!;
    expect(row.lastEventAt!.getTime()).toBe(T(10).getTime());
    expect(row.plan).toBe("pro");
    expect(await b.db.select().from(subscriptions)).toHaveLength(1);
    expect(await eventRows()).toHaveLength(10);
  });

  it("keeps the first failure's time and ends up cleared when a failure and a later success race, 20 accounts, both orders", async () => {
    const ids = await Promise.all(Array.from({ length: 20 }, makeUser));
    const { clients, close } = await separateConnections(40);
    try {
      const calls = ids.flatMap((userId, i) => {
        const failed = ev("payment.failed", userId, 1);
        const paid = ev("payment.succeeded", userId, 2);
        const pair = [() => clients[2 * i]!.service.applyEvent(failed), () => clients[2 * i + 1]!.service.applyEvent(paid)];
        return i % 2 ? pair.reverse() : pair;
      });
      await together(calls);
    } finally {
      await close();
    }
    for (const userId of ids) expect(await rowFor(userId), userId).toMatchObject({ status: "active", pastDueSince: null });
  });
});


/* ======================================================================== routes */

/** Test-only values, deliberately not price-shaped: the shipped table holds none and no price is written anywhere in code. */
const COMPLETE: PlanDisplayTable = {
  plus: { price: "TEST-PRICE-PLUS", currency: "TEST-CURRENCY", tax: "TEST-TAX-NOTE", period: "test-period" },
  pro: { price: "TEST-PRICE-PRO", currency: "TEST-CURRENCY", tax: "TEST-TAX-NOTE", period: "test-period" },
};
const withNull = (plan: PaidPlanId, field: "price" | "currency" | "tax" | "period"): PlanDisplayTable => ({ ...COMPLETE, [plan]: { ...COMPLETE[plan], [field]: null } });

const MARKER = "MARKER-secret-text-0042";
const billingOn = { BINHI_BILLING_ENABLED: "true", BINHI_BILLING_PROVIDER: "fake" };
const enforced = { BINHI_PLANS_ENFORCED: "true", BINHI_PLANS_CUTOFF: "2020-01-01T00:00:00Z" };

function logCapture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(String(chunk));
      cb();
    },
  });
  return { stream, text: () => lines.join("") };
}

/** A provider that throws, to show what the routes do when the provider is down. */
class BrokenProvider extends FakeProvider {
  override async createCheckout(): Promise<{ url: string }> {
    throw new Error(`provider down ${MARKER}`);
  }
  override async createPortal(): Promise<{ url: string }> {
    throw new Error(`provider down ${MARKER}`);
  }
  override async cancelSubscription(): Promise<void> {
    throw new Error(`provider down ${MARKER}`);
  }
}

/** A provider that answers with an address the page must not be sent to. */
class UnsafeProvider extends FakeProvider {
  override async createCheckout(): Promise<{ url: string }> {
    return { url: "javascript:alert(1)" };
  }
}

/** A signed-in account. Its email is verified unless `verified: false` (D-W9: only a verified account can pay). */
async function sessionFor(app: BinhiApp, opts: { verified?: boolean } = {}): Promise<Session> {
  const id = newId("usr");
  const email = `${id}@example.com`;
  await app.db.insert(users).values({ id, email, passwordHash: "not-a-real-hash", displayName: "Tester", emailVerifiedAt: opts.verified === false ? null : new Date() });
  const session = await app.services.sessions.create(id, "billing-test");
  return { cookie: `${SESSION_COOKIE}=${session.token}`, user: { id, email, displayName: "Tester" } };
}

/** What a provider would post: no cookie, no CSRF header, the exact body and the signature headers. */
const deliver = (app: BinhiApp, p: { body: string; headers: Record<string, string> }, extra: Record<string, string> = {}) =>
  app.app.inject({ method: "POST", url: "/api/billing/webhook", headers: { "content-type": "application/json", ...p.headers, ...extra }, payload: p.body });

describe("billing routes with billing off (the shipped default)", () => {
  let off: BinhiApp;
  let provider: FakeProvider;
  beforeAll(async () => {
    provider = new FakeProvider();
    // A provider is configured and the display table is complete, but the switch is off: nothing may happen.
    off = await testApp({ BINHI_BILLING_PROVIDER: "fake" }, { billingProvider: provider, planDisplay: COMPLETE });
  });
  afterAll(async () => off.close());

  it("refuses checkout and portal with 403 BILLING_DISABLED, signed in or not, and never calls the provider", async () => {
    const s = await sessionFor(off);
    for (const who of [s, null]) {
      const checkout = await api(off.app, who).post("/api/billing/checkout", { plan: "plus", renewalConfirmed: true });
      expect(checkout.statusCode).toBe(403);
      expect(checkout.json().error.code).toBe("BILLING_DISABLED");
      const portal = await api(off.app, who).post("/api/billing/portal", {});
      expect(portal.statusCode).toBe(403);
      expect(portal.json().error.code).toBe("BILLING_DISABLED");
    }
    expect(provider.checkouts).toHaveLength(0);
    expect(provider.portals).toHaveLength(0);
  });

  it("refuses a webhook with 403 BILLING_DISABLED and stores nothing, even with a valid signature", async () => {
    const s = await sessionFor(off);
    const res = await deliver(off, provider.emit("subscription.updated", { userId: s.user.id }));
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("BILLING_DISABLED");
    expect(await off.db.select().from(billingEvents)).toHaveLength(0);
    expect(await off.db.select().from(subscriptions)).toHaveLength(0);
  });

  it("reports disabled in the status and needs sign-in", async () => {
    const s = await sessionFor(off);
    const res = await api(off.app, s).get("/api/billing/status");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ enabled: false, subscribed: false });
    expect(res.headers["cache-control"]).toBe("no-store");
    expect((await api(off.app, null).get("/api/billing/status")).statusCode).toBe(401);
  });

  it("leaves the plan endpoint exactly as it was", async () => {
    const s = await sessionFor(off);
    const res = await api(off.app, s).get("/api/account/plan");
    expect(Object.keys(res.json()).sort()).toEqual(["limits", "plan", "usage"]);
  });
});

describe("checkout and portal with billing on", () => {
  let on: BinhiApp;
  let provider: FakeProvider;
  const logs = logCapture();
  beforeAll(async () => {
    provider = new FakeProvider();
    on = await testApp({ ...billingOn, ...enforced }, { billingProvider: provider, planDisplay: COMPLETE, logStream: logs.stream });
  });
  afterAll(async () => on.close());
  beforeEach(async () => {
    provider.checkouts.length = 0;
    provider.portals.length = 0;
    provider.cancellations.length = 0;
    await on.sql`truncate binhi_subscriptions, binhi_billing_events`;
  });

  it("needs sign-in for checkout, portal and status: 401 and the provider is not called", async () => {
    expect((await api(on.app, null).post("/api/billing/checkout", { plan: "plus", renewalConfirmed: true })).statusCode).toBe(401);
    expect((await api(on.app, null).post("/api/billing/portal", {})).statusCode).toBe(401);
    expect((await api(on.app, null).get("/api/billing/status")).statusCode).toBe(401);
    expect(provider.checkouts).toHaveLength(0);
    expect(provider.portals).toHaveLength(0);
  });

  it("needs the CSRF request header on checkout and portal", async () => {
    const s = await sessionFor(on);
    for (const url of ["/api/billing/checkout", "/api/billing/portal"]) {
      const res = await on.app.inject({ method: "POST", url, headers: { cookie: s.cookie }, payload: { plan: "plus", renewalConfirmed: true } });
      expect(res.statusCode, url).toBe(403);
    }
    expect(provider.checkouts).toHaveLength(0);
  });

  it("reports enabled in the status", async () => {
    const s = await sessionFor(on);
    expect((await api(on.app, s).get("/api/billing/status")).json()).toEqual({ enabled: true, subscribed: false, emailVerified: true });
  });

  it("returns the provider's payment address, and builds the return addresses from the configured public URL only", async () => {
    const s = await sessionFor(on);
    const res = await api(on.app, s).post(
      "/api/billing/checkout",
      { plan: "pro", renewalConfirmed: true, successUrl: "https://evil.example/ok", cancelUrl: "https://evil.example/no", returnUrl: "https://evil.example/back" },
      { headers: { origin: "https://evil.example", referer: "https://evil.example/x", "x-forwarded-host": "evil.example" } },
    );
    expect(res.statusCode).toBe(200);
    const { url } = res.json();
    expect(new URL(url).hostname).toBe("fake-billing.invalid");
    expect(provider.checkouts).toEqual([{ userId: s.user.id, email: s.user.email, plan: "pro", successUrl: "https://binhi.test/account?billing=success", cancelUrl: "https://binhi.test/account?billing=cancelled" }]);
    expect(JSON.stringify(provider.checkouts)).not.toContain("evil");
  });

  it("refuses a plan that cannot be bought: 400 and the provider is not called", async () => {
    const s = await sessionFor(on);
    for (const plan of ["free", "legacy", "enterprise", "", 5, null]) {
      const res = await api(on.app, s).post("/api/billing/checkout", { plan, renewalConfirmed: true });
      expect(res.statusCode, String(plan)).toBe(400);
    }
    expect((await api(on.app, s).post("/api/billing/checkout", { renewalConfirmed: true })).statusCode).toBe(400);
    expect(provider.checkouts).toHaveLength(0);
  });

  it("refuses without the renewal confirmation: 400 RENEWAL_NOT_CONFIRMED, only a real true counts, the provider is not called", async () => {
    const s = await sessionFor(on);
    for (const body of [{ plan: "plus" }, { plan: "plus", renewalConfirmed: false }, { plan: "plus", renewalConfirmed: "true" }, { plan: "plus", renewalConfirmed: 1 }, { plan: "plus", renewalConfirmed: null }]) {
      const res = await api(on.app, s).post("/api/billing/checkout", body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      expect(res.json().error.code).toBe("RENEWAL_NOT_CONFIRMED");
    }
    expect(provider.checkouts).toHaveLength(0);
  });

  it("starts nothing for a browser that never ticked the box: no subscription row, no provider call", async () => {
    const s = await sessionFor(on);
    await api(on.app, s).post("/api/billing/checkout", { plan: "plus", renewalConfirmed: false });
    expect(await on.db.select().from(subscriptions)).toHaveLength(0);
    expect(provider.checkouts).toHaveLength(0);
  });

  describe("an account that already has a subscription (fix round 1)", () => {
    async function withRow(status: "active" | "past_due" | "canceled", extra: { cancelAtPeriodEnd?: boolean } = {}) {
      const s = await sessionFor(on);
      await on.sql`insert into binhi_subscriptions (id, user_id, plan, status, provider, provider_customer_id, provider_subscription_id, cancel_at_period_end, last_event_at) values (${newId("sub")}, ${s.user.id}, 'plus', ${status}, 'fake', 'cus_first', 'sub_first', ${extra.cancelAtPeriodEnd === true}, now())`;
      return s;
    }
    const checkout = (s: Session, plan = "pro", renewalConfirmed: unknown = true) => api(on.app, s).post("/api/billing/checkout", { plan, renewalConfirmed });
    const rowOf = async (id: string) => (await on.db.select().from(subscriptions).where(eq(subscriptions.userId, id)))[0];

    it.each([
      ["active", {}],
      ["past_due", {}],
      ["active and set to end at the period end", { cancelAtPeriodEnd: true }],
    ] as const)("refuses a second checkout with 409 ALREADY_SUBSCRIBED when the subscription is %s, and the provider is not called", async (name, extra) => {
      const status = name.startsWith("past_due") ? "past_due" : "active";
      const s = await withRow(status, extra);
      const before = await rowOf(s.user.id);
      for (const plan of ["plus", "pro"]) {
        const res = await checkout(s, plan);
        expect(res.statusCode, `${name} ${plan}`).toBe(409);
        expect(res.json().error.code).toBe("ALREADY_SUBSCRIBED");
        expect(res.json().error.message).toMatch(/Manage billing/);
      }
      expect(provider.checkouts).toHaveLength(0);
      expect(await rowOf(s.user.id)).toEqual(before);
      expect(await on.db.select().from(billingEvents)).toHaveLength(0);
    });

    it("lets a canceled subscription buy again: the provider is called once", async () => {
      const s = await withRow("canceled");
      const res = await checkout(s, "pro");
      expect(res.statusCode).toBe(200);
      expect(provider.checkouts.map((c) => c.plan)).toEqual(["pro"]);
    });

    it("lets an account with no subscription row buy: the provider is called once", async () => {
      const s = await sessionFor(on);
      expect(await rowOf(s.user.id)).toBeUndefined();
      expect((await checkout(s, "plus")).statusCode).toBe(200);
      expect(provider.checkouts.map((c) => c.plan)).toEqual(["plus"]);
    });

    it("keeps the order of the other checks: sign-in, enabled, disclosure and renewal are decided before this one", async () => {
      const s = await withRow("active");
      // Not confirmed: 400 comes first, even for a subscribed account.
      const unconfirmed = await checkout(s, "pro", false);
      expect(unconfirmed.statusCode).toBe(400);
      expect(unconfirmed.json().error.code).toBe("RENEWAL_NOT_CONFIRMED");
      // Signed out: 401 first.
      expect((await api(on.app, null).post("/api/billing/checkout", { plan: "pro", renewalConfirmed: true })).statusCode).toBe(401);
      // Disclosure incomplete: 409 DISCLOSURE_INCOMPLETE first, not ALREADY_SUBSCRIBED.
      const gap = await testApp({ ...billingOn }, { billingProvider: provider, planDisplay: withNull("pro", "price"), truncate: false });
      try {
        const res = await api(gap.app, s).post("/api/billing/checkout", { plan: "pro", renewalConfirmed: true });
        expect(res.json().error.code).toBe("DISCLOSURE_INCOMPLETE");
      } finally {
        await gap.close();
      }
      expect(provider.checkouts).toHaveLength(0);
    });

    it("never refuses another account because of this account's subscription", async () => {
      await withRow("active");
      const other = await sessionFor(on);
      expect((await checkout(other, "plus")).statusCode).toBe(200);
    });

    it("tells the page whether the account is subscribed, in the status answer", async () => {
      const none = await sessionFor(on);
      expect((await api(on.app, none).get("/api/billing/status")).json()).toEqual({ enabled: true, subscribed: false, emailVerified: true });
      for (const [status, subscribed] of [["active", true], ["past_due", true], ["canceled", false]] as const) {
        await on.sql`truncate binhi_subscriptions`;
        const s = await withRow(status);
        expect((await api(on.app, s).get("/api/billing/status")).json(), status).toEqual({ enabled: true, subscribed, emailVerified: true });
      }
    });

    it("leaves the plan endpoint's fields exactly as they were for a subscribed account", async () => {
      const s = await withRow("active");
      expect(Object.keys((await api(on.app, s).get("/api/account/plan")).json()).sort()).toEqual(["limits", "plan", "usage"]);
    });
  });

  it.each(["price", "currency", "tax", "period"] as const)("refuses with 409 DISCLOSURE_INCOMPLETE while the plan's %s is null, even when the renewal is confirmed, and the provider is not called", async (field) => {
    const gap = await testApp({ ...billingOn }, { billingProvider: provider, planDisplay: withNull("plus", field), truncate: false });
    try {
      const s = await sessionFor(gap);
      const res = await api(gap.app, s).post("/api/billing/checkout", { plan: "plus", renewalConfirmed: true });
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe("DISCLOSURE_INCOMPLETE");
      // The other plan is complete and still works.
      expect((await api(gap.app, s).post("/api/billing/checkout", { plan: "pro", renewalConfirmed: true })).statusCode).toBe(200);
    } finally {
      await gap.close();
    }
    expect(provider.checkouts.map((c) => c.plan)).toEqual(["pro"]);
  });

  it("offers both plans under the shipped table: Plus $9 and Pro $24 a month in US dollars, tax added at checkout", async () => {
    expect(PLAN_DISPLAY.plus).toEqual({ price: "$9", currency: "USD (US dollars)", tax: TAX_ADDED_AT_CHECKOUT, period: "month" });
    expect(PLAN_DISPLAY.pro).toEqual({ price: "$24", currency: "USD (US dollars)", tax: TAX_ADDED_AT_CHECKOUT, period: "month" });
    const before = provider.checkouts.length;
    const shipped = await testApp({ ...billingOn }, { billingProvider: provider, truncate: false });
    try {
      for (const plan of ["plus", "pro"]) {
        const s = await sessionFor(shipped);
        const res = await api(shipped.app, s).post("/api/billing/checkout", { plan, renewalConfirmed: true });
        expect(res.statusCode).toBe(200);
      }
    } finally {
      await shipped.close();
    }
    expect(provider.checkouts.slice(before).map((c) => c.plan)).toEqual(["plus", "pro"]);
  });

  it("refuses checkout with 403 EMAIL_NOT_VERIFIED for an account whose email is not verified, without calling the provider; the portal is not gated", async () => {
    const before = provider.checkouts.length;
    const s = await sessionFor(on, { verified: false });
    const res = await api(on.app, s).post("/api/billing/checkout", { plan: "plus", renewalConfirmed: true });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toEqual({ code: "EMAIL_NOT_VERIFIED", message: EMAIL_NOT_VERIFIED });
    expect(provider.checkouts).toHaveLength(before);
    const status = await api(on.app, s).get("/api/billing/status");
    expect(status.json()).toEqual({ enabled: true, subscribed: false, emailVerified: false });
    // The portal answers on its own terms (no subscription yet), never with EMAIL_NOT_VERIFIED.
    const portal = await api(on.app, s).post("/api/billing/portal", {});
    expect(portal.json().error.code).toBe("NO_SUBSCRIPTION");
  });

  it("reports a verified account as verified in the status answer", async () => {
    const s = await sessionFor(on);
    const status = await api(on.app, s).get("/api/billing/status");
    expect(status.json()).toMatchObject({ enabled: true, emailVerified: true });
  });

  it("says plainly that the provider is not working, without echoing its error, and charges nothing", async () => {
    const broken = await testApp({ ...billingOn }, { billingProvider: new BrokenProvider(), planDisplay: COMPLETE, truncate: false, logStream: logs.stream });
    try {
      const s = await sessionFor(broken);
      const res = await api(broken.app, s).post("/api/billing/checkout", { plan: "plus", renewalConfirmed: true });
      expect(res.statusCode).toBe(502);
      expect(res.json().error.code).toBe("BILLING_FAILED");
      expect(res.body).not.toContain(MARKER);
      expect(res.json().error.message).toMatch(/Nothing was charged/);
      expect(await broken.db.select().from(subscriptions)).toHaveLength(0);
    } finally {
      await broken.close();
    }
    expect(logs.text()).not.toContain(MARKER);
  });

  it("never sends the page to an address that is not https", async () => {
    const odd = await testApp({ ...billingOn }, { billingProvider: new UnsafeProvider(), planDisplay: COMPLETE, truncate: false });
    try {
      const s = await sessionFor(odd);
      const res = await api(odd.app, s).post("/api/billing/checkout", { plan: "plus", renewalConfirmed: true });
      expect(res.statusCode).toBe(502);
      expect(res.body).not.toContain("javascript");
    } finally {
      await odd.close();
    }
  });

  it("opens the provider's portal for the account's own customer, with a return address from the configured URL", async () => {
    const s = await sessionFor(on);
    const other = await sessionFor(on);
    const svc = on.services.billing;
    await svc.applyEvent(fake.event("subscription.updated", { userId: s.user.id, providerCustomerId: "cus_mine" }));
    await svc.applyEvent(fake.event("subscription.updated", { userId: other.user.id, providerCustomerId: "cus_other" }));
    const res = await api(on.app, s).post("/api/billing/portal", { customerId: "cus_other", returnUrl: "https://evil.example" }, { headers: { origin: "https://evil.example" } });
    expect(res.statusCode).toBe(200);
    expect(new URL(res.json().url).hostname).toBe("fake-billing.invalid");
    expect(provider.portals).toEqual([{ customerId: "cus_mine", returnUrl: "https://binhi.test/account" }]);
  });

  it("answers 409 NO_SUBSCRIPTION to the portal for an account with none, and does not call the provider", async () => {
    const s = await sessionFor(on);
    const res = await api(on.app, s).post("/api/billing/portal", {});
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("NO_SUBSCRIPTION");
    expect(provider.portals).toHaveLength(0);
  });

  it("says plainly that the provider is not working when the portal fails", async () => {
    const broken = await testApp({ ...billingOn }, { billingProvider: new BrokenProvider(), planDisplay: COMPLETE, truncate: false });
    try {
      const s = await sessionFor(broken);
      await broken.services.billing.applyEvent(fake.event("subscription.updated", { userId: s.user.id }));
      const res = await api(broken.app, s).post("/api/billing/portal", {});
      expect(res.statusCode).toBe(502);
      expect(res.json().error.code).toBe("BILLING_FAILED");
      expect(res.body).not.toContain(MARKER);
    } finally {
      await broken.close();
    }
  });

  it("changes no plan when the browser returns from checkout: only a verified webhook does", async () => {
    const s = await sessionFor(on);
    const plan = async () => (await api(on.app, s).get("/api/account/plan")).json().plan;
    expect(await plan()).toBe("free");
    const checkout = await api(on.app, s).post("/api/billing/checkout", { plan: "plus", renewalConfirmed: true });
    expect(checkout.statusCode).toBe(200);
    // The browser comes back by the success address the server gave the provider, signed in, as the person would.
    const success = new URL(provider.checkouts[0]!.successUrl);
    const back = await on.app.inject({ method: "GET", url: success.pathname + success.search, headers: { cookie: s.cookie } });
    expect([200, 404]).toContain(back.statusCode); // the page itself is the client app; no server route behind it exists
    for (const url of ["/api/billing/success", "/api/billing/return", "/api/billing/checkout?status=success"]) {
      expect((await api(on.app, s).get(url)).statusCode, url).toBe(404);
    }
    expect(await plan()).toBe("free");
    expect(await on.db.select().from(subscriptions)).toHaveLength(0);
    expect(await on.db.select().from(billingEvents)).toHaveLength(0);
    // A webhook with the wrong secret changes nothing either.
    const forged = fake.emit("subscription.updated", { userId: s.user.id }, { secret: "not-the-provider-secret-at-all-0000" });
    expect((await deliver(on, forged)).statusCode).toBe(400);
    expect(await plan()).toBe("free");
    // The provider's verified word does.
    expect((await deliver(on, fake.emit("subscription.updated", { userId: s.user.id, plan: "plus" }))).statusCode).toBe(200);
    expect(await plan()).toBe("plus");
  });

  it("writes the subscription table from one place only: the billing service", () => {
    const root = path.resolve(__dirname, "..", "..", "src");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(name)) files.push(full);
      }
    };
    walk(root);
    const writes = (text: string) => /\b(?:insert|update|delete)\(\s*subscriptions\s*\)/.test(text) || /\b(?:insert into|update|delete from)\s+binhi_subscriptions\b/i.test(text);
    const writers = files.filter((f) => writes(readFileSync(f, "utf8")));
    expect(writers.map((f) => path.relative(root, f).split(path.sep).join("/"))).toEqual(["server/billing/service.ts"]);
  });

  it("keeps the email out of every log line", async () => {
    const s = await sessionFor(on);
    await api(on.app, s).post("/api/billing/checkout", { plan: "plus", renewalConfirmed: true });
    await api(on.app, s).post("/api/billing/portal", {});
    expect(logs.text()).not.toContain(s.user.email);
  });
});

describe("the webhook", () => {
  let hook: BinhiApp;
  let provider: FakeProvider;
  const logs = logCapture();
  beforeAll(async () => {
    provider = new FakeProvider();
    hook = await testApp({ ...billingOn }, { billingProvider: provider, logStream: logs.stream });
    b = hook; // the helpers at the top of this file read the app through b
  });
  afterAll(async () => hook.close());
  beforeEach(async () => {
    await hook.sql`truncate binhi_subscriptions, binhi_billing_events`;
  });
  const count = async () => ({ events: (await hook.db.select().from(billingEvents)).length, subs: (await hook.db.select().from(subscriptions)).length });

  it("applies a signed event with no session and no CSRF header, and answers 200 with the outcome", async () => {
    const s = await sessionFor(hook);
    const res = await deliver(hook, provider.emit("subscription.updated", { userId: s.user.id, plan: "pro" }));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ results: ["applied"] });
    expect(await rowFor(s.user.id)).toMatchObject({ plan: "pro", status: "active" });
  });

  it("answers 200 for a duplicate, a stale event and an unknown user, and changes nothing more", async () => {
    const s = await sessionFor(hook);
    const newer = provider.emit("subscription.updated", { userId: s.user.id, occurredAt: T(10) });
    expect((await deliver(hook, newer)).json()).toEqual({ results: ["applied"] });
    const after = await rowFor(s.user.id);
    const again = await deliver(hook, newer);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual({ results: ["duplicate"] });
    const stale = await deliver(hook, provider.emit("subscription.canceled", { userId: s.user.id, occurredAt: T(5) }));
    expect(stale.statusCode).toBe(200);
    expect(stale.json()).toEqual({ results: ["stale"] });
    const unknown = await deliver(hook, provider.emit("subscription.updated", { userId: "usr_nobody_here" }));
    expect(unknown.statusCode).toBe(200);
    expect(unknown.json()).toEqual({ results: ["unknown_user"] });
    expect(await rowFor(s.user.id)).toEqual(after);
    expect((await count()).subs).toBe(1);
  });

  it("answers 200 and changes no row for an event that arrives after the account was deleted", async () => {
    const s = await sessionFor(hook);
    await deliver(hook, provider.emit("subscription.updated", { userId: s.user.id, plan: "pro" }));
    const before = await rowFor(s.user.id);
    // Delete through the real route, as the person would, with an account that has a password.
    const made = await hook.app.inject({ method: "POST", url: "/api/auth/signup", headers: { "x-binhi-request": "editor" }, payload: { email: "deleter@example.com", password: "correct horse battery", displayName: "D" } });
    expect(made.statusCode).toBe(200);
    const deleter = { id: made.json().user.id as string, cookie: `${made.cookies[0]!.name}=${made.cookies[0]!.value}` };
    await deliver(hook, provider.emit("subscription.updated", { userId: deleter.id, plan: "plus" }));
    const row = await rowFor(deleter.id);
    expect((await hook.app.inject({ method: "DELETE", url: "/api/auth/account", headers: { "x-binhi-request": "editor", cookie: deleter.cookie }, payload: { password: "correct horse battery" } })).statusCode).toBe(200);
    for (const type of ["payment.failed", "subscription.canceled", "subscription.updated"] as const) {
      const res = await deliver(hook, provider.emit(type, { userId: deleter.id }));
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ results: ["unknown_user"] });
    }
    expect(await rowFor(deleter.id)).toEqual(row);
    expect(await rowFor(s.user.id)).toEqual(before);
  });

  it("handles several events in one delivery, in order, answering each", async () => {
    const s = await sessionFor(hook);
    const a = provider.event("subscription.updated", { userId: s.user.id, occurredAt: T(1), plan: "plus" });
    const b2 = provider.event("payment.failed", { userId: s.user.id, occurredAt: T(2) });
    const c = provider.event("payment.failed", { userId: s.user.id, occurredAt: T(0) });
    const res = await deliver(hook, provider.signedBody([a, b2, c, a]));
    expect(res.json()).toEqual({ results: ["applied", "applied", "stale", "duplicate"] });
    expect(await rowFor(s.user.id)).toMatchObject({ status: "past_due" });
  });

  it("answers 400 to a bad signature and stores nothing", async () => {
    const s = await sessionFor(hook);
    const good = provider.emit("subscription.updated", { userId: s.user.id });
    const attempts = [
      { body: good.body.replace(s.user.id, "usr_other"), headers: good.headers },
      { body: good.body, headers: {} },
      { body: good.body, headers: { "x-fake-signature": `t=1,v1=${"0".repeat(64)}` } },
      provider.emit("subscription.updated", { userId: s.user.id }, { secret: "wrong-secret-wrong-secret-wrong-0000" }),
      provider.emit("subscription.updated", { userId: s.user.id }, { timestamp: Date.now() - 3_600_000 }),
    ];
    for (const a of attempts) {
      const res = await deliver(hook, a);
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe("BAD_SIGNATURE");
    }
    expect(await count()).toEqual({ events: 0, subs: 0 });
  });

  it("answers 400 to a signed body that is not in the expected shape, and stores nothing", async () => {
    const bad = '{"events":[{"id":"x"}]}';
    const res = await deliver(hook, { body: bad, headers: provider.sign(bad) });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("BAD_PAYLOAD");
    expect(await count()).toEqual({ events: 0, subs: 0 });
  });

  it("hands the provider the exact raw body, byte for byte, whatever its content type", async () => {
    const seen: string[] = [];
    const spy = new (class extends FakeProvider {
      override parseWebhook(raw: string, headers: Record<string, string | undefined>) {
        seen.push(raw);
        return super.parseWebhook(raw, headers);
      }
    })();
    const app2 = await testApp({ ...billingOn }, { billingProvider: spy, truncate: false });
    try {
      const body = `{ "events" :   [ ]  } \n  é`; // odd spacing and non-ASCII: a re-serialised body would differ
      for (const type of ["application/json", "text/plain", "application/octet-stream", "application/x-www-form-urlencoded"]) {
        await app2.app.inject({ method: "POST", url: "/api/billing/webhook", headers: { "content-type": type, ...spy.sign(body) }, payload: body });
      }
      expect(seen).toEqual([body, body, body, body]);
    } finally {
      await app2.close();
    }
  });

  it("is the only route with a raw body: every other route parses JSON as before", async () => {
    const s = await sessionFor(hook);
    // The sibling billing route parses JSON, and a broken JSON body is an ordinary Fastify 400 there, never a signature error.
    const parsed = await api(hook.app, s).post("/api/billing/checkout", { plan: "plus", renewalConfirmed: false });
    expect(parsed.json().error.code).toBe("RENEWAL_NOT_CONFIRMED");
    const broken = await hook.app.inject({ method: "POST", url: "/api/billing/checkout", headers: { "x-binhi-request": "editor", cookie: s.cookie, "content-type": "application/json" }, payload: "{ not json" });
    expect(broken.statusCode).toBe(400);
    expect(broken.json().error.code).not.toBe("BAD_SIGNATURE");
    expect(broken.json().error.code).not.toBe("BAD_PAYLOAD");
    // Other routes still refuse media types they never accepted (the webhook's catch-all did not leak out).
    const text = await hook.app.inject({ method: "POST", url: "/api/auth/login", headers: { "x-binhi-request": "editor", "content-type": "application/xml" }, payload: "<a/>" });
    expect(text.statusCode).toBe(415);
    const textSites = await hook.app.inject({ method: "POST", url: "/api/sites", headers: { "x-binhi-request": "editor", cookie: s.cookie, "content-type": "application/xml" }, payload: "<a/>" });
    expect(textSites.statusCode).toBe(415);
    // JSON on an unrelated route is still parsed into an object.
    const login = await api(hook.app, null).post("/api/auth/login", { email: "nobody@example.com", password: "wrong password here" });
    expect(login.statusCode).toBe(401);
    const site = await api(hook.app, s).post("/api/sites", { name: "Still JSON", templateId: "blank" });
    expect(site.statusCode).toBe(200);
    expect(site.json().site.name).toBe("Still JSON");
    // The webhook, by contrast, takes the same body as raw bytes (and then fails the signature, not the media type).
    const hookText = await hook.app.inject({ method: "POST", url: "/api/billing/webhook", headers: { "content-type": "application/xml" }, payload: "<a/>" });
    expect(hookText.statusCode).toBe(400);
    expect(hookText.json().error.code).toBe("BAD_SIGNATURE");
  });

  it("exempts only that exact path from the CSRF header: every other POST still needs it", async () => {
    const s = await sessionFor(hook);
    for (const url of ["/api/billing/checkout", "/api/billing/portal", "/api/sites", "/api/auth/login", "/api/auth/logout", "/api/ai/drafts", "/api/projects", "/api/billing/webhook/", "/api/billing/webhook/extra", "/api/billing/webhooks", "/api/billing/webhook2"]) {
      const res = await hook.app.inject({ method: "POST", url, headers: { cookie: s.cookie, "content-type": "application/json" }, payload: "{}" });
      expect(res.statusCode, url).toBe(403);
      expect(res.json().error.message, url).toBe("Missing request header");
    }
    // Other methods on the webhook path are not routes at all.
    for (const method of ["GET", "PUT", "DELETE"] as const) {
      expect((await hook.app.inject({ method, url: "/api/billing/webhook", headers: { "x-binhi-request": "editor" } })).statusCode, method).toBe(404);
    }
    // PUT and DELETE elsewhere still need the header, as before.
    expect((await hook.app.inject({ method: "DELETE", url: "/api/auth/account", headers: { cookie: s.cookie } })).statusCode).toBe(403);
  });

  it("refuses a body over the size limit with 413 and stores nothing", async () => {
    const big = "a".repeat(WEBHOOK_MAX_BYTES + 1);
    const res = await hook.app.inject({ method: "POST", url: "/api/billing/webhook", headers: { "content-type": "application/json", ...provider.sign(big) }, payload: big });
    expect(res.statusCode).toBe(413);
    // A body just under the limit is read (and fails its shape, not its size).
    const ok = "a".repeat(WEBHOOK_MAX_BYTES);
    const near = await hook.app.inject({ method: "POST", url: "/api/billing/webhook", headers: { "content-type": "application/json", ...provider.sign(ok) }, payload: ok });
    expect(near.statusCode).toBe(400);
    expect(near.json().error.code).toBe("BAD_PAYLOAD");
    expect(await count()).toEqual({ events: 0, subs: 0 });
  });

  it("never writes the raw body, a signature, the secret or an email to a log line or a response", async () => {
    const s = await sessionFor(hook);
    const body = provider.signedBody([provider.event("subscription.updated", { userId: s.user.id, providerCustomerId: `cus_${MARKER}`, providerSubscriptionId: `sub_${MARKER}` })]);
    const sig = body.headers["x-fake-signature"]!;
    const good = await deliver(hook, body);
    const bad = await deliver(hook, { body: body.body.replace("subscription.updated", "payment.failed"), headers: body.headers });
    const text = await hook.app.inject({ method: "POST", url: "/api/billing/webhook", headers: { "content-type": "text/plain", "x-fake-signature": `t=1,v1=${MARKER}` }, payload: MARKER });
    for (const res of [good, bad, text]) {
      expect(res.body).not.toContain(MARKER);
      expect(res.body).not.toContain(s.user.id);
      expect(res.body).not.toContain(sig);
    }
    const log = logs.text();
    expect(log).toMatch(/billing webhook/);
    for (const secret of [MARKER, body.body, sig, sig.split("v1=")[1]!, FAKE_SECRET, s.user.email, s.user.id]) expect(log).not.toContain(secret);
    expect(JSON.stringify(await hook.sql`select * from binhi_billing_events`)).not.toContain(MARKER);
  });

  it("is rate limited: past the limit the answer is 429 and nothing more is read or stored", async () => {
    const limited = await testApp({ ...billingOn }, { billingProvider: provider, truncate: false });
    try {
      const bad = { body: "{}", headers: {} };
      const codes: number[] = [];
      for (let i = 0; i < WEBHOOK_LIMIT + 5; i++) codes.push((await deliver(limited, bad)).statusCode);
      expect(codes.slice(0, WEBHOOK_LIMIT).every((c) => c === 400)).toBe(true);
      expect(codes.slice(WEBHOOK_LIMIT)).toEqual([429, 429, 429, 429, 429]);
      // Even a correctly signed event is held back once the limit is reached.
      const s = await sessionFor(limited);
      const held = await deliver(limited, provider.emit("subscription.updated", { userId: s.user.id }));
      expect(held.statusCode).toBe(429);
      expect(await limited.db.select().from(subscriptions)).toHaveLength(0);
    } finally {
      await limited.close();
    }
  });
});

/* ============================================================ account deletion */

const PASSWORD = "correct horse battery";

describe("deleting an account that has a subscription", () => {
  let app: BinhiApp;
  let provider: FakeProvider;
  let snapshots: { deletedAt: Date | null; sites: number }[];
  const logs = logCapture();
  const states = new Map<string, { deletedAt: Date | null; sites: number }>();

  /** Records what the account looked like at the moment of the cancel call, to show it came first. */
  class WatchingProvider extends FakeProvider {
    override async cancelSubscription(id: string): Promise<void> {
      const [row] = await app.sql`select u.deleted_at, (select count(*)::int from binhi_sites s where s.owner_id = u.id and s.deleted_at is null) as sites from binhi_users u where u.id = (select user_id from binhi_subscriptions where provider_subscription_id = ${id})`;
      snapshots.push({ deletedAt: row!.deleted_at, sites: row!.sites });
      return super.cancelSubscription(id);
    }
  }

  beforeAll(async () => {
    snapshots = [];
    provider = new WatchingProvider();
    app = await testApp({ ...billingOn }, { billingProvider: provider, logStream: logs.stream });
    b = app; // the helpers at the top of this file read the app through b
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    snapshots.length = 0;
    provider.cancellations.length = 0;
    states.clear();
  });

  async function accountWithSubscription(opts: { status?: "active" | "past_due" | "canceled"; subscriptionId?: string | null } = {}) {
    const email = `${newId("usr")}@example.com`;
    const res = await app.app.inject({ method: "POST", url: "/api/auth/signup", headers: { "x-binhi-request": "editor" }, payload: { email, password: PASSWORD, displayName: "Del" } });
    expect(res.statusCode).toBe(200);
    const id = res.json().user.id as string;
    const cookie = `${res.cookies[0]!.name}=${res.cookies[0]!.value}`;
    const s: Session = { cookie, user: { id, email, displayName: "Del" } };
    await api(app.app, s).post("/api/sites", { name: "Keep me", templateId: "blank" });
    if (opts.status) {
      const sub = opts.subscriptionId === undefined ? `sub_${id}` : opts.subscriptionId;
      await app.sql`insert into binhi_subscriptions (id, user_id, plan, status, provider, provider_customer_id, provider_subscription_id, last_event_at) values (${newId("sub")}, ${id}, 'plus', ${opts.status}, 'fake', ${`cus_${id}`}, ${sub}, now())`;
    }
    return s;
  }
  const remove = (s: Session, password: string | undefined = PASSWORD) => api(app.app, s).del("/api/auth/account", password ? { password } : undefined);
  const userRow = async (id: string) => (await app.db.select().from(users).where(eq(users.id, id)))[0]!;

  it("cancels the subscription at the provider first, before anything of the account is changed, and then deletes the account", async () => {
    const s = await accountWithSubscription({ status: "active" });
    const res = await remove(s);
    expect(res.statusCode).toBe(200);
    expect(provider.cancellations).toEqual([`sub_${s.user.id}`]);
    // At the moment of the cancel call the account was whole: not deleted, its website still there.
    expect(snapshots).toEqual([{ deletedAt: null, sites: 1 }]);
    expect((await userRow(s.user.id)).deletedAt).toBeInstanceOf(Date);
  });

  it("keeps the subscription row, exactly as it was, so the billing record survives the deletion", async () => {
    const s = await accountWithSubscription({ status: "past_due" });
    const before = await rowFor(s.user.id);
    expect((await remove(s)).statusCode).toBe(200);
    expect(await rowFor(s.user.id)).toEqual(before);
    // The account itself is only marked deleted, so a later purge can find the row through the account.
    const found = await app.sql`select s.id from binhi_subscriptions s join binhi_users u on u.id = s.user_id where u.deleted_at is not null and s.user_id = ${s.user.id}`;
    expect(found).toHaveLength(1);
  });

  it("stops with a plain message when the provider cannot cancel, and leaves the account exactly as it was", async () => {
    const broken = await testApp({ ...billingOn }, { billingProvider: new BrokenProvider(), truncate: false, logStream: logs.stream });
    try {
      const email = `${newId("usr")}@example.com`;
      const made = await broken.app.inject({ method: "POST", url: "/api/auth/signup", headers: { "x-binhi-request": "editor" }, payload: { email, password: PASSWORD, displayName: "Del" } });
      const id = made.json().user.id as string;
      const s: Session = { cookie: `${made.cookies[0]!.name}=${made.cookies[0]!.value}`, user: { id, email, displayName: "Del" } };
      await api(broken.app, s).post("/api/sites", { name: "Keep me", templateId: "blank" });
      await broken.sql`insert into binhi_subscriptions (id, user_id, plan, status, provider, provider_customer_id, provider_subscription_id, last_event_at) values (${newId("sub")}, ${id}, 'pro', 'active', 'fake', 'cus_x', 'sub_x', now())`;
      const userBefore = (await broken.db.select().from(users).where(eq(users.id, id)))[0]!;
      const subBefore = (await broken.db.select().from(subscriptions).where(eq(subscriptions.userId, id)))[0]!;

      const res = await api(broken.app, s).del("/api/auth/account", { password: PASSWORD });
      expect(res.statusCode).toBe(502);
      expect(res.json().error.code).toBe("BILLING_CANCEL_FAILED");
      expect(res.json().error.message).toMatch(/not been deleted/i);
      expect(res.json().error.message).toMatch(/try again/i);
      expect(res.body).not.toContain(MARKER);

      // Untouched: the account row, the session, the website, the subscription row; the person is still signed in.
      expect((await broken.db.select().from(users).where(eq(users.id, id)))[0]).toEqual(userBefore);
      expect((await broken.db.select().from(subscriptions).where(eq(subscriptions.userId, id)))[0]).toEqual(subBefore);
      expect((await api(broken.app, s).get("/api/sites")).json().sites).toHaveLength(1);
      expect((await api(broken.app, s).get("/api/auth/me")).json().user.id).toBe(id);
      expect((await api(broken.app, null).post("/api/auth/login", { email, password: PASSWORD })).statusCode).toBe(200);
    } finally {
      await broken.close();
    }
    expect(logs.text()).not.toContain(MARKER);
  });

  it("lets the person try again once the provider works, and then deletes", async () => {
    let failing = true;
    const flaky = new (class extends FakeProvider {
      override async cancelSubscription(id: string): Promise<void> {
        if (failing) throw new Error("down");
        return super.cancelSubscription(id);
      }
    })();
    const again = await testApp({ ...billingOn }, { billingProvider: flaky, truncate: false });
    try {
      const email = `${newId("usr")}@example.com`;
      const made = await again.app.inject({ method: "POST", url: "/api/auth/signup", headers: { "x-binhi-request": "editor" }, payload: { email, password: PASSWORD, displayName: "Del" } });
      const id = made.json().user.id as string;
      const s: Session = { cookie: `${made.cookies[0]!.name}=${made.cookies[0]!.value}`, user: { id, email, displayName: "Del" } };
      await again.sql`insert into binhi_subscriptions (id, user_id, plan, status, provider_subscription_id, last_event_at) values (${newId("sub")}, ${id}, 'plus', 'active', 'sub_y', now())`;
      expect((await api(again.app, s).del("/api/auth/account", { password: PASSWORD })).statusCode).toBe(502);
      failing = false;
      expect((await api(again.app, s).del("/api/auth/account", { password: PASSWORD })).statusCode).toBe(200);
      expect(flaky.cancellations).toEqual(["sub_y"]);
    } finally {
      await again.close();
    }
  });

  it("does not call the provider before the password is checked", async () => {
    const s = await accountWithSubscription({ status: "active" });
    const res = await remove(s, "not the right password");
    expect(res.statusCode).toBe(401);
    expect(provider.cancellations).toHaveLength(0);
    expect((await userRow(s.user.id)).deletedAt).toBeNull();
  });

  it("does not call the provider when the account has no subscription row, and deletes", async () => {
    const s = await accountWithSubscription();
    expect((await remove(s)).statusCode).toBe(200);
    expect(provider.cancellations).toHaveLength(0);
  });

  it("does not call the provider when the row has no provider subscription id, and deletes", async () => {
    const s = await accountWithSubscription({ status: "active", subscriptionId: null });
    expect((await remove(s)).statusCode).toBe(200);
    expect(provider.cancellations).toHaveLength(0);
  });

  it("does not call the provider for a subscription that is already canceled, and deletes (there is nothing left to cancel)", async () => {
    const s = await accountWithSubscription({ status: "canceled" });
    expect((await remove(s)).statusCode).toBe(200);
    expect(provider.cancellations).toHaveLength(0);
  });

  it("does not call anything when no provider is configured, and deletes", async () => {
    const none = await testApp({}, { truncate: false });
    try {
      const email = `${newId("usr")}@example.com`;
      const made = await none.app.inject({ method: "POST", url: "/api/auth/signup", headers: { "x-binhi-request": "editor" }, payload: { email, password: PASSWORD, displayName: "Del" } });
      const id = made.json().user.id as string;
      const s: Session = { cookie: `${made.cookies[0]!.name}=${made.cookies[0]!.value}`, user: { id, email, displayName: "Del" } };
      await none.sql`insert into binhi_subscriptions (id, user_id, plan, status, provider_subscription_id, last_event_at) values (${newId("sub")}, ${id}, 'plus', 'active', 'sub_z', now())`;
      expect((await api(none.app, s).del("/api/auth/account", { password: PASSWORD })).statusCode).toBe(200);
    } finally {
      await none.close();
    }
  });

  it("still cancels when billing has since been switched off but the provider is configured (nobody keeps being billed)", async () => {
    const quiet = new FakeProvider();
    const off = await testApp({ BINHI_BILLING_PROVIDER: "fake" }, { billingProvider: quiet, truncate: false });
    try {
      const email = `${newId("usr")}@example.com`;
      const made = await off.app.inject({ method: "POST", url: "/api/auth/signup", headers: { "x-binhi-request": "editor" }, payload: { email, password: PASSWORD, displayName: "Del" } });
      const id = made.json().user.id as string;
      const s: Session = { cookie: `${made.cookies[0]!.name}=${made.cookies[0]!.value}`, user: { id, email, displayName: "Del" } };
      await off.sql`insert into binhi_subscriptions (id, user_id, plan, status, provider_subscription_id, last_event_at) values (${newId("sub")}, ${id}, 'plus', 'active', 'sub_off', now())`;
      expect((await api(off.app, s).del("/api/auth/account", { password: PASSWORD })).statusCode).toBe(200);
      expect(quiet.cancellations).toEqual(["sub_off"]);
    } finally {
      await off.close();
    }
  });

  it("keeps the email and the provider's words out of the log", async () => {
    const s = await accountWithSubscription({ status: "active" });
    await remove(s);
    expect(logs.text()).not.toContain(s.user.email);
  });
});
