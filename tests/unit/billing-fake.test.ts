/**
 * The fake billing provider (Task 6, step 1). It signs bodies with an HMAC and a fixed test secret and
 * can emit each event type. No network, no database, no real provider.
 */
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { FAKE_SIGNATURE_HEADER, FAKE_TOLERANCE_MS, FAKE_WEBHOOK_SECRET, FakeProvider } from "../../src/server/billing/fake.js";
import { BadPayload, BadSignature, type NormalizedEvent } from "../../src/server/billing/provider.js";
import { PLAN_DISPLAY, TAX_ADDED_AT_CHECKOUT, PLANS, isDisclosureComplete } from "../../src/core/plans.js";

const T0 = Date.parse("2026-12-07T10:00:00Z");
const TYPES: NormalizedEvent["type"][] = ["subscription.updated", "payment.failed", "payment.succeeded", "subscription.canceled"];

const fixedClock = (at = T0) => new FakeProvider({ now: () => at });
const sign = (body: string, secret: string, t: number) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;

describe("FakeProvider signatures", () => {
  it("parses a body with a valid signature", () => {
    const p = fixedClock();
    const { body, headers } = p.emit("subscription.updated", { userId: "usr_a" });
    const events = p.parseWebhook(body, headers);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "subscription.updated", userId: "usr_a", plan: "plus", status: "active" });
  });

  it("signs with HMAC-SHA256 over the timestamp, a dot and the exact body, using the fixed test secret", () => {
    const p = fixedClock();
    const body = '{"events":[]}';
    expect(p.sign(body)[FAKE_SIGNATURE_HEADER]).toBe(sign(body, FAKE_WEBHOOK_SECRET, T0));
    expect(FAKE_WEBHOOK_SECRET.length).toBeGreaterThanOrEqual(32);
  });

  it("rejects a tampered body", () => {
    const p = fixedClock();
    const { body, headers } = p.emit("payment.failed", { userId: "usr_a" });
    for (const tampered of [body.replace("usr_a", "usr_b"), `${body} `, body.replace("payment.failed", "payment.succeeded"), ""]) {
      expect(() => p.parseWebhook(tampered, headers)).toThrow(BadSignature);
    }
  });

  it("rejects the wrong secret", () => {
    const p = fixedClock();
    const { body, headers } = p.emit("payment.succeeded", { userId: "usr_a" }, { secret: "some-other-secret-that-is-long-enough" });
    expect(() => p.parseWebhook(body, headers)).toThrow(BadSignature);
  });

  it("rejects a missing, empty or malformed signature header", () => {
    const p = fixedClock();
    const { body, headers } = p.emit("payment.succeeded", { userId: "usr_a" });
    const good = headers[FAKE_SIGNATURE_HEADER]!;
    const bad: Record<string, string | undefined>[] = [
      {},
      { [FAKE_SIGNATURE_HEADER]: undefined },
      { [FAKE_SIGNATURE_HEADER]: "" },
      { [FAKE_SIGNATURE_HEADER]: "garbage" },
      { [FAKE_SIGNATURE_HEADER]: good.replace(/v1=.*/, "v1=zz") },
      { [FAKE_SIGNATURE_HEADER]: good.replace(/v1=.*/, "v1=") },
      { [FAKE_SIGNATURE_HEADER]: good.replace("t=", "x=") },
      { [FAKE_SIGNATURE_HEADER]: `${good},v1=${"0".repeat(64)}` },
    ];
    for (const h of bad) expect(() => p.parseWebhook(body, h)).toThrow(BadSignature);
  });

  it("finds the header whatever the case of its name", () => {
    const p = fixedClock();
    const { body, headers } = p.emit("payment.succeeded", { userId: "usr_a" });
    expect(p.parseWebhook(body, { "X-Fake-Signature": headers[FAKE_SIGNATURE_HEADER] })).toHaveLength(1);
  });

  it("enforces a timestamp tolerance in both directions", () => {
    const body = '{"events":[]}';
    const at = (t: number) => ({ [FAKE_SIGNATURE_HEADER]: sign(body, FAKE_WEBHOOK_SECRET, t) });
    const p = fixedClock();
    expect(p.parseWebhook(body, at(T0 - FAKE_TOLERANCE_MS))).toEqual([]);
    expect(p.parseWebhook(body, at(T0 + FAKE_TOLERANCE_MS))).toEqual([]);
    expect(() => p.parseWebhook(body, at(T0 - FAKE_TOLERANCE_MS - 1))).toThrow(BadSignature);
    expect(() => p.parseWebhook(body, at(T0 + FAKE_TOLERANCE_MS + 1))).toThrow(BadSignature);
  });

  it("never puts the body, the signature or the secret in an error message", () => {
    const p = fixedClock();
    const { body, headers } = p.emit("payment.failed", { userId: "usr_marker_user" });
    let message = "";
    try {
      p.parseWebhook(body.replace("usr_marker_user", "usr_other"), headers);
    } catch (e) {
      message = String((e as Error).message);
    }
    expect(message).not.toContain("marker");
    expect(message).not.toContain(headers[FAKE_SIGNATURE_HEADER]!);
    expect(message).not.toContain(FAKE_WEBHOOK_SECRET);
  });
});

describe("FakeProvider events", () => {
  it.each(TYPES)("round-trips a %s event, with real dates", (type) => {
    const p = fixedClock();
    const wanted = p.event(type, { userId: "usr_a", plan: "pro", periodEnd: new Date("2027-01-07T00:00:00Z"), cancelAtPeriodEnd: true, occurredAt: new Date("2026-12-07T09:59:00Z") });
    const { body, headers } = p.signedBody([wanted]);
    const [got] = p.parseWebhook(body, headers);
    expect(got).toEqual(wanted);
    expect(got!.periodEnd).toBeInstanceOf(Date);
    expect(got!.occurredAt).toBeInstanceOf(Date);
  });

  it("gives each type its status: updated and succeeded are active, failed is past due, canceled is canceled", () => {
    const p = fixedClock();
    const status = (type: NormalizedEvent["type"]) => p.event(type, { userId: "usr_a" }).status;
    expect(status("subscription.updated")).toBe("active");
    expect(status("payment.succeeded")).toBe("active");
    expect(status("payment.failed")).toBe("past_due");
    expect(status("subscription.canceled")).toBe("canceled");
  });

  it("keeps a null period end, and carries several events in one body in order", () => {
    const p = fixedClock();
    const a = p.event("subscription.updated", { userId: "usr_a", periodEnd: null });
    const b = p.event("payment.failed", { userId: "usr_a" });
    const { body, headers } = p.signedBody([a, b]);
    const events = p.parseWebhook(body, headers);
    expect(events.map((e) => e.id)).toEqual([a.id, b.id]);
    expect(events[0]!.periodEnd).toBeNull();
  });

  it("gives every generated event its own id", () => {
    const p = fixedClock();
    const ids = new Set(Array.from({ length: 50 }, () => p.event("payment.succeeded", { userId: "usr_a" }).id));
    expect(ids.size).toBe(50);
  });

  it("refuses a signed body that is not the expected shape, with BadPayload and no echo of the body", () => {
    const p = fixedClock();
    const bad = [
      "not json",
      "[]",
      '{"events":"x"}',
      JSON.stringify({ events: [{ id: "e1", type: "refund.issued", userId: "u", plan: "plus", status: "active", periodEnd: null, cancelAtPeriodEnd: false, providerCustomerId: "c", providerSubscriptionId: "s", occurredAt: "2026-12-07T10:00:00Z" }] }),
      JSON.stringify({ events: [{ id: "e1", type: "payment.failed", userId: "u", plan: "enterprise", status: "active", periodEnd: null, cancelAtPeriodEnd: false, providerCustomerId: "c", providerSubscriptionId: "s", occurredAt: "2026-12-07T10:00:00Z" }] }),
      JSON.stringify({ events: [{ id: "e1", type: "payment.failed", userId: "u", plan: "plus", status: "trialing", periodEnd: null, cancelAtPeriodEnd: false, providerCustomerId: "c", providerSubscriptionId: "s", occurredAt: "2026-12-07T10:00:00Z" }] }),
      JSON.stringify({ events: [{ id: "e1", type: "payment.failed", userId: "u", plan: "plus", status: "past_due", periodEnd: null, cancelAtPeriodEnd: false, providerCustomerId: "c", providerSubscriptionId: "s", occurredAt: "yesterday" }] }),
    ];
    for (const body of bad) {
      let error: unknown;
      try {
        p.parseWebhook(body, p.sign(body));
      } catch (e) {
        error = e;
      }
      expect(error, body).toBeInstanceOf(BadPayload);
      expect(error, body).not.toBeInstanceOf(BadSignature);
      expect(String((error as Error).message)).not.toContain("refund");
    }
  });
});

describe("FakeProvider checkout, portal and cancel", () => {
  it("returns an address that can never resolve, records what it was asked, and keeps the email out of it", async () => {
    const p = fixedClock();
    const { url } = await p.createCheckout({ userId: "usr_a", email: "someone@example.com", plan: "plus", successUrl: "https://binhi.test/account?billing=success", cancelUrl: "https://binhi.test/account?billing=cancelled" });
    expect(new URL(url).hostname.endsWith(".invalid")).toBe(true);
    expect(url).not.toContain("someone");
    expect(url).not.toContain("example.com");
    expect(p.checkouts).toEqual([{ userId: "usr_a", email: "someone@example.com", plan: "plus", successUrl: "https://binhi.test/account?billing=success", cancelUrl: "https://binhi.test/account?billing=cancelled" }]);
  });

  it("records portal and cancel calls", async () => {
    const p = fixedClock();
    const { url } = await p.createPortal({ customerId: "fake_cus_1", returnUrl: "https://binhi.test/account" });
    expect(new URL(url).hostname.endsWith(".invalid")).toBe(true);
    await p.cancelSubscription("fake_sub_1");
    expect(p.portals).toEqual([{ customerId: "fake_cus_1", returnUrl: "https://binhi.test/account" }]);
    expect(p.cancellations).toEqual(["fake_sub_1"]);
  });

  it("is named fake", () => {
    expect(new FakeProvider().name).toBe("fake");
  });
});

describe("PLAN_DISPLAY (the Before you pay values)", () => {
  it("holds the founder's decisions (D-W4, D-W5, 2026-12-12): Plus $9 and Pro $24 a month, in US dollars, tax added at checkout", () => {
    expect(Object.keys(PLAN_DISPLAY).sort()).toEqual(["plus", "pro"]);
    expect(PLAN_DISPLAY.plus).toEqual({ price: "$9", currency: "USD (US dollars)", tax: TAX_ADDED_AT_CHECKOUT, period: "month" });
    expect(PLAN_DISPLAY.pro).toEqual({ price: "$24", currency: "USD (US dollars)", tax: TAX_ADDED_AT_CHECKOUT, period: "month" });
    for (const plan of ["plus", "pro"] as const) expect(isDisclosureComplete(PLAN_DISPLAY[plan])).toBe(true);
  });

  it("cannot be changed at run time, so nothing in production code can set a price", () => {
    expect(Object.isFrozen(PLAN_DISPLAY)).toBe(true);
    expect(Object.isFrozen(PLAN_DISPLAY.plus)).toBe(true);
    expect(() => {
      (PLAN_DISPLAY.plus as { price: string | null }).price = "1";
    }).toThrow(TypeError);
  });

  it("counts a disclosure as complete only when all four fields hold text", () => {
    expect(isDisclosureComplete({ price: "1.00", currency: "USD", tax: "tax included", period: "month" })).toBe(true);
    for (const field of ["price", "currency", "tax", "period"] as const) {
      expect(isDisclosureComplete({ price: "1.00", currency: "USD", tax: "tax included", period: "month", [field]: null })).toBe(false);
      expect(isDisclosureComplete({ price: "1.00", currency: "USD", tax: "tax included", period: "month", [field]: "  " })).toBe(false);
    }
  });

  it("leaves PLANS itself unchanged: no price field in any plan", () => {
    for (const limits of Object.values(PLANS)) expect(Object.keys(limits).sort()).toEqual(["aiDraftsPerDay", "maxMediaBytesPerSite", "maxMediaFilesPerSite", "maxProjects", "maxSites"]);
  });
});
