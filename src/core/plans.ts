/**
 * Plan definitions. This is the only place the plan numbers live: the server
 * reads them through the entitlement service and the client shows whatever the
 * server reports. Tier names and limits are the
 * founder's choice (decision D-W4, 2026-12-12). `PLAN_DISPLAY` holds the decided prices, shown only while billing is on.
 *
 * Limits block creating new things. They never delete or hide anything an
 * account already has.
 */

export type PaidPlanId = "plus" | "pro";
export type PlanId = "legacy" | "free" | PaidPlanId;
export type SubscriptionStatus = "active" | "past_due" | "canceled";

export interface PlanLimits {
  aiDraftsPerDay: number;
  maxSites: number;
  maxProjects: number;
  maxMediaBytesPerSite: number;
  maxMediaFilesPerSite: number;
}

const MB = 1024 * 1024;

export const PLANS: Record<PlanId, PlanLimits> = {
  // Today's limits, kept for accounts that existed before plans were enforced.
  legacy: { aiDraftsPerDay: 5, maxSites: 50, maxProjects: 500, maxMediaBytesPerSite: 200 * MB, maxMediaFilesPerSite: 500 },
  free: { aiDraftsPerDay: 5, maxSites: 3, maxProjects: 50, maxMediaBytesPerSite: 50 * MB, maxMediaFilesPerSite: 500 },
  plus: { aiDraftsPerDay: 30, maxSites: 10, maxProjects: 250, maxMediaBytesPerSite: 200 * MB, maxMediaFilesPerSite: 500 },
  pro: { aiDraftsPerDay: 100, maxSites: 50, maxProjects: 500, maxMediaBytesPerSite: 200 * MB, maxMediaFilesPerSite: 500 },
};

/**
 * Neutral names for people to read. The grandfathered plan is shown as
 * "Current plan" because "legacy" reads as a downgrade. These are placeholders
 * until the founder picks names.
 */
export const PLAN_LABELS: Record<PlanId, string> = {
  legacy: "Current plan",
  free: "Free",
  plus: "Plus",
  pro: "Pro",
};

/** A paid account that fails to pay keeps its plan for this long after the first failed payment. */
export const PAST_DUE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

export interface PlanInput {
  /** BINHI_PLANS_ENFORCED. While false, everyone has the legacy limits. */
  enforced: boolean;
  /** BINHI_PLANS_CUTOFF. Accounts created strictly before this time are grandfathered. */
  cutoff: Date | null;
  userCreatedAt: Date;
  /** The current time, passed in so this function stays pure. */
  now: Date;
  subscription: { plan: PaidPlanId; status: SubscriptionStatus; pastDueSince: Date | null } | null;
}

/**
 * Which plan an account is on. Pure: no clock, no database.
 *
 * - not enforced: legacy for everyone;
 * - an active subscription gives its plan;
 * - past due keeps the plan until pastDueSince plus the grace period, and at
 *   exactly that instant the grace has ended (a past due row with no recorded
 *   start has no grace to run);
 * - otherwise legacy if the account was created strictly before the cutoff
 *   (so an account created exactly at the cutoff is free), else free.
 *   Enforcement on with no cutoff cannot be told apart by age, so nobody is
 *   moved below legacy; startup refuses that configuration anyway.
 */
export function resolvePlan(i: PlanInput): PlanId {
  if (!i.enforced) return "legacy";
  const sub = i.subscription;
  if (sub) {
    if (sub.status === "active") return sub.plan;
    if (sub.status === "past_due" && sub.pastDueSince && i.now.getTime() < sub.pastDueSince.getTime() + PAST_DUE_GRACE_MS) return sub.plan;
  }
  if (!i.cutoff) return "legacy";
  return i.userCreatedAt.getTime() < i.cutoff.getTime() ? "legacy" : "free";
}

/**
 * True for an account that existed before plans were enforced: created strictly before the cutoff, or any
 * account while enforcement is off or has no cutoff (the same rule resolvePlan uses for its legacy answer).
 */
export function isGrandfathered(i: Pick<PlanInput, "enforced" | "cutoff" | "userCreatedAt">): boolean {
  if (!i.enforced || !i.cutoff) return true;
  return i.userCreatedAt.getTime() < i.cutoff.getTime();
}

const LIMIT_FIELDS = Object.keys(PLANS.legacy) as (keyof PlanLimits)[];

/**
 * The plan and the limits that apply to an account. Pure, like resolvePlan, which still decides the plan.
 *
 * An account from before the cutoff never falls below what it had (spec D-W7 and section 7): each of its limits
 * is the larger of its plan's number and legacy's, field by field. So an old account paying for Plus keeps
 * legacy's 50 websites and 500 projects and also gets Plus's larger AI allowance. An account created at or after
 * the cutoff gets its plan's own numbers. A fresh object every time, never the shared table.
 */
export function effectiveLimits(i: PlanInput): { plan: PlanId; limits: PlanLimits } {
  const plan = resolvePlan(i);
  const own = PLANS[plan];
  if (!isGrandfathered(i)) return { plan, limits: { ...own } };
  const floor = PLANS.legacy;
  const limits = { ...own };
  for (const f of LIMIT_FIELDS) limits[f] = Math.max(own[f], floor[f]);
  return { plan, limits };
}

/**
 * What a person must be shown before paying for a plan: price, currency, tax and the renewal period. A field
 * may be `null` while undecided (it was, for every field, until 2026-12-12). While any field of a plan is null, checkout for that plan is refused (409 DISCLOSURE_INCOMPLETE) and the
 * account page offers no payment. The table is frozen so nothing in production code can set a price at run
 * time; tests give the server their own table through an app option, never by changing this one.
 */
export interface PlanDisplay {
  price: string | null;
  currency: string | null;
  tax: string | null;
  /** The renewal period in words, such as "month". Completes "I understand this renews every {period} until I cancel". */
  period: string | null;
}
export type PlanDisplayTable = Readonly<Record<PaidPlanId, Readonly<PlanDisplay>>>;

// Founder decisions 2026-12-12: prices Plus 9 and Pro 24 a month (D-W4); worldwide, priced in US dollars, through
// Paddle as merchant of record (D-W5). Tax is added on top at checkout: Paddle works out and collects the tax due
// where the buyer lives. These values are shown only while billing is on, which it is not.
export const TAX_ADDED_AT_CHECKOUT = "Any sales tax, VAT or GST due where you live is added at checkout, before you pay.";
export const PLAN_DISPLAY: PlanDisplayTable = Object.freeze({
  plus: Object.freeze({ price: "$9", currency: "USD (US dollars)", tax: TAX_ADDED_AT_CHECKOUT, period: "month" }),
  pro: Object.freeze({ price: "$24", currency: "USD (US dollars)", tax: TAX_ADDED_AT_CHECKOUT, period: "month" }),
});

/** True only when all four fields hold text. A plan with any missing field cannot be offered for payment. */
export function isDisclosureComplete(d: Readonly<PlanDisplay>): boolean {
  return [d.price, d.currency, d.tax, d.period].every((v) => typeof v === "string" && v.trim() !== "");
}
