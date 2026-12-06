/**
 * Billing (Task 6): applying provider events (review focus 2), then the webhook, checkout and portal routes,
 * then account deletion. Disposable test database only. The provider is the fake one; nothing leaves this machine.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { BinhiApp } from "../../src/server/app.js";
import { createDb } from "../../src/server/db/client.js";
import { billingEvents, subscriptions, users } from "../../src/server/db/schema.js";
import { newId } from "../../src/core/ids.js";
import { PAST_DUE_GRACE_MS } from "../../src/core/plans.js";
import { BillingService } from "../../src/server/billing/service.js";
import { EntitlementService } from "../../src/server/billing/entitlements.js";
import { FakeProvider } from "../../src/server/billing/fake.js";
import type { NormalizedEvent } from "../../src/server/billing/provider.js";
import { TEST_DATABASE_URL, testApp } from "../helpers.js";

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
