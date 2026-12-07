import { describe, expect, it } from "vitest";
import { PAST_DUE_GRACE_MS, PLANS, effectiveLimits, isGrandfathered, resolvePlan, type PlanId, type PlanInput, type PlanLimits } from "../../src/core/plans.js";

const DAY = 24 * 60 * 60 * 1000;
const CUTOFF = new Date("2027-01-01T00:00:00.000Z");
const NOW = new Date("2027-03-01T12:00:00.000Z");

function input(over: Partial<PlanInput> = {}): PlanInput {
  return { enforced: true, cutoff: CUTOFF, userCreatedAt: new Date("2026-06-01T00:00:00.000Z"), now: NOW, subscription: null, ...over };
}

describe("plan table", () => {
  it("holds the founder's sketch numbers in one place", () => {
    expect(PLANS.legacy).toEqual({ aiDraftsPerDay: 5, maxSites: 50, maxProjects: 500, maxMediaBytesPerSite: 200 * 1024 * 1024, maxMediaFilesPerSite: 500 });
    expect(PLANS.free).toEqual({ aiDraftsPerDay: 5, maxSites: 3, maxProjects: 50, maxMediaBytesPerSite: 50 * 1024 * 1024, maxMediaFilesPerSite: 500 });
    expect(PLANS.plus).toEqual({ aiDraftsPerDay: 30, maxSites: 10, maxProjects: 250, maxMediaBytesPerSite: 200 * 1024 * 1024, maxMediaFilesPerSite: 500 });
    expect(PLANS.pro).toEqual({ aiDraftsPerDay: 100, maxSites: 50, maxProjects: 500, maxMediaBytesPerSite: 200 * 1024 * 1024, maxMediaFilesPerSite: 500 });
    expect(PLANS.free.maxSites).toBe(3);
  });

  it("allows 500 files per website on every plan", () => {
    for (const plan of Object.values(PLANS)) expect(plan.maxMediaFilesPerSite).toBe(500);
  });

  it("uses a grace period of seven days", () => {
    expect(PAST_DUE_GRACE_MS).toBe(7 * DAY);
  });
});

describe("resolvePlan: enforcement off", () => {
  it("gives legacy for every input", () => {
    const subs: PlanInput["subscription"][] = [
      null,
      { plan: "plus", status: "active", pastDueSince: null },
      { plan: "pro", status: "active", pastDueSince: null },
      { plan: "pro", status: "past_due", pastDueSince: new Date(NOW.getTime() - 30 * DAY) },
      { plan: "plus", status: "canceled", pastDueSince: null },
    ];
    const created = [new Date("2020-01-01T00:00:00.000Z"), CUTOFF, new Date(CUTOFF.getTime() + 5 * DAY), NOW];
    for (const subscription of subs) for (const userCreatedAt of created) for (const cutoff of [null, CUTOFF]) {
      expect(resolvePlan(input({ enforced: false, cutoff, userCreatedAt, subscription }))).toBe("legacy");
    }
  });
});

describe("resolvePlan: enforced, no subscription", () => {
  it("is legacy one millisecond before the cutoff", () => {
    expect(resolvePlan(input({ userCreatedAt: new Date(CUTOFF.getTime() - 1) }))).toBe("legacy");
  });
  it("is free exactly at the cutoff", () => {
    expect(resolvePlan(input({ userCreatedAt: new Date(CUTOFF.getTime()) }))).toBe("free");
  });
  it("is free after the cutoff", () => {
    expect(resolvePlan(input({ userCreatedAt: new Date(CUTOFF.getTime() + 1) }))).toBe("free");
    expect(resolvePlan(input({ userCreatedAt: NOW }))).toBe("free");
  });
  it("follows the same rule when the cutoff is still in the future", () => {
    const future = new Date(NOW.getTime() + 30 * DAY);
    // created before the cutoff, so legacy, even though that account is brand new
    expect(resolvePlan(input({ cutoff: future, userCreatedAt: NOW }))).toBe("legacy");
    expect(resolvePlan(input({ cutoff: future, userCreatedAt: new Date(future.getTime() - 1) }))).toBe("legacy");
    expect(resolvePlan(input({ cutoff: future, userCreatedAt: new Date(future.getTime()) }))).toBe("free");
  });
  it("does not downgrade anyone when enforcement is on without a cutoff (startup refuses this; the function stays safe)", () => {
    expect(resolvePlan(input({ cutoff: null, userCreatedAt: NOW }))).toBe("legacy");
  });
});

describe("resolvePlan: subscriptions", () => {
  it("gives the paid plan for an active subscription, whatever the account's age", () => {
    for (const userCreatedAt of [new Date("2026-01-01T00:00:00.000Z"), NOW]) {
      expect(resolvePlan(input({ userCreatedAt, subscription: { plan: "plus", status: "active", pastDueSince: null } }))).toBe("plus");
      expect(resolvePlan(input({ userCreatedAt, subscription: { plan: "pro", status: "active", pastDueSince: null } }))).toBe("pro");
    }
  });

  it("keeps the paid plan while past due inside the seven days", () => {
    const since = new Date(NOW.getTime() - 3 * DAY);
    expect(resolvePlan(input({ subscription: { plan: "pro", status: "past_due", pastDueSince: since } }))).toBe("pro");
    const justInside = new Date(NOW.getTime() - PAST_DUE_GRACE_MS + 1);
    expect(resolvePlan(input({ subscription: { plan: "plus", status: "past_due", pastDueSince: justInside } }))).toBe("plus");
  });

  it("treats exactly pastDueSince plus the grace as expired", () => {
    const since = new Date(NOW.getTime() - PAST_DUE_GRACE_MS);
    expect(resolvePlan(input({ subscription: { plan: "pro", status: "past_due", pastDueSince: since }, userCreatedAt: NOW }))).toBe("free");
    expect(resolvePlan(input({ subscription: { plan: "pro", status: "past_due", pastDueSince: since } }))).toBe("legacy");
  });

  it("returns by account age once the grace has passed", () => {
    const since = new Date(NOW.getTime() - 20 * DAY);
    expect(resolvePlan(input({ userCreatedAt: new Date(CUTOFF.getTime() - 1), subscription: { plan: "plus", status: "past_due", pastDueSince: since } }))).toBe("legacy");
    expect(resolvePlan(input({ userCreatedAt: CUTOFF, subscription: { plan: "plus", status: "past_due", pastDueSince: since } }))).toBe("free");
  });

  it("treats a past due row with no recorded start as expired", () => {
    expect(resolvePlan(input({ userCreatedAt: NOW, subscription: { plan: "pro", status: "past_due", pastDueSince: null } }))).toBe("free");
  });

  it("returns a canceled subscription by account age, never below what the account had", () => {
    expect(resolvePlan(input({ userCreatedAt: new Date(CUTOFF.getTime() - 1), subscription: { plan: "pro", status: "canceled", pastDueSince: null } }))).toBe("legacy");
    expect(resolvePlan(input({ userCreatedAt: CUTOFF, subscription: { plan: "pro", status: "canceled", pastDueSince: null } }))).toBe("free");
  });

  it("does not read the clock", () => {
    // Same input, same answer, whatever the real time: the only time is the `now` field.
    const sub = { plan: "plus" as const, status: "past_due" as const, pastDueSince: new Date("2020-01-01T00:00:00.000Z") };
    expect(resolvePlan(input({ now: new Date("2020-01-02T00:00:00.000Z"), subscription: sub }))).toBe("plus");
    expect(resolvePlan(input({ now: new Date("2020-01-08T00:00:00.000Z"), subscription: sub }))).toBe("legacy");
  });
});

/**
 * Final review finding 2: an account that existed before the cutoff must never fall below the limits it had
 * (spec D-W7 and section 7), even while it pays for a plan whose own numbers are lower in some field (Plus has
 * 10 websites and 250 projects; legacy has 50 and 500). For such an account each limit is the larger of its plan's
 * number and legacy's. resolvePlan itself is unchanged: the account is still on Plus.
 */
describe("effectiveLimits: an account from before the cutoff never falls below legacy", () => {
  const OLD = new Date(CUTOFF.getTime() - DAY);
  const NEW = new Date(CUTOFF.getTime() + DAY);
  const FIELDS = Object.keys(PLANS.legacy) as (keyof PlanLimits)[];
  const maxOf = (plan: PlanId): PlanLimits => Object.fromEntries(FIELDS.map((f) => [f, Math.max(PLANS[plan][f], PLANS.legacy[f])])) as unknown as PlanLimits;

  it("gives an old account with an active Plus subscription at least legacy's websites and projects, and Plus's larger AI allowance", () => {
    const r = effectiveLimits(input({ userCreatedAt: OLD, subscription: { plan: "plus", status: "active", pastDueSince: null } }));
    expect(r.plan).toBe("plus");
    expect(r.limits).toEqual({ aiDraftsPerDay: 30, maxSites: 50, maxProjects: 500, maxMediaBytesPerSite: 200 * 1024 * 1024, maxMediaFilesPerSite: 500 });
  });

  it("does the same while past due inside the grace period, and gives legacy once the grace has passed", () => {
    const inside = effectiveLimits(input({ userCreatedAt: OLD, subscription: { plan: "plus", status: "past_due", pastDueSince: new Date(NOW.getTime() - DAY) } }));
    expect(inside.plan).toBe("plus");
    expect(inside.limits).toEqual(maxOf("plus"));
    const after = effectiveLimits(input({ userCreatedAt: OLD, subscription: { plan: "plus", status: "past_due", pastDueSince: new Date(NOW.getTime() - PAST_DUE_GRACE_MS - DAY) } }));
    expect(after).toEqual({ plan: "legacy", limits: PLANS.legacy });
  });

  it("gives an old account whose subscription was canceled the legacy limits", () => {
    expect(effectiveLimits(input({ userCreatedAt: OLD, subscription: { plan: "plus", status: "canceled", pastDueSince: null } }))).toEqual({ plan: "legacy", limits: PLANS.legacy });
  });

  it("leaves an account created at or after the cutoff on its plan's own numbers, paid, past due, canceled or none", () => {
    for (const createdAt of [CUTOFF, NEW]) {
      expect(effectiveLimits(input({ userCreatedAt: createdAt, subscription: { plan: "plus", status: "active", pastDueSince: null } }))).toEqual({ plan: "plus", limits: PLANS.plus });
      expect(effectiveLimits(input({ userCreatedAt: createdAt, subscription: { plan: "pro", status: "past_due", pastDueSince: new Date(NOW.getTime() - DAY) } }))).toEqual({ plan: "pro", limits: PLANS.pro });
      expect(effectiveLimits(input({ userCreatedAt: createdAt, subscription: { plan: "plus", status: "canceled", pastDueSince: null } }))).toEqual({ plan: "free", limits: PLANS.free });
      expect(effectiveLimits(input({ userCreatedAt: createdAt }))).toEqual({ plan: "free", limits: PLANS.free });
    }
  });

  it("takes the larger number field by field for every plan, so no field is ever lowered, including fields where the plan beats legacy", () => {
    for (const plan of ["plus", "pro"] as const) {
      const r = effectiveLimits(input({ userCreatedAt: OLD, subscription: { plan, status: "active", pastDueSince: null } }));
      expect(r.limits).toEqual(maxOf(plan));
      for (const f of FIELDS) {
        expect(r.limits[f], `${plan}.${f}`).toBeGreaterThanOrEqual(PLANS.legacy[f]);
        expect(r.limits[f], `${plan}.${f}`).toBeGreaterThanOrEqual(PLANS[plan][f]);
      }
    }
    // Plus's AI allowance is above legacy's, so the maximum keeps Plus's number there.
    expect(PLANS.plus.aiDraftsPerDay).toBeGreaterThan(PLANS.legacy.aiDraftsPerDay);
    expect(effectiveLimits(input({ userCreatedAt: OLD, subscription: { plan: "plus", status: "active", pastDueSince: null } })).limits.aiDraftsPerDay).toBe(PLANS.plus.aiDraftsPerDay);
  });

  it("never returns the shared table itself, so a caller cannot change PLANS by editing the answer", () => {
    const r = effectiveLimits(input({ userCreatedAt: NEW }));
    expect(r.limits).not.toBe(PLANS.free);
    const old = effectiveLimits(input({ userCreatedAt: OLD }));
    expect(old.limits).not.toBe(PLANS.legacy);
  });

  it("calls an account grandfathered only when it was created strictly before the cutoff, or when there is no cutoff or no enforcement", () => {
    expect(isGrandfathered({ enforced: true, cutoff: CUTOFF, userCreatedAt: new Date(CUTOFF.getTime() - 1) })).toBe(true);
    expect(isGrandfathered({ enforced: true, cutoff: CUTOFF, userCreatedAt: CUTOFF })).toBe(false);
    expect(isGrandfathered({ enforced: true, cutoff: null, userCreatedAt: NEW })).toBe(true);
    expect(isGrandfathered({ enforced: false, cutoff: CUTOFF, userCreatedAt: NEW })).toBe(true);
  });

  it("with enforcement off gives legacy to everyone, subscribed or not", () => {
    expect(effectiveLimits(input({ enforced: false, userCreatedAt: NEW, subscription: { plan: "plus", status: "active", pastDueSince: null } }))).toEqual({ plan: "legacy", limits: PLANS.legacy });
  });
});
