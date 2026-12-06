/**
 * Plan definitions. This is the only place the plan numbers live: the server
 * reads them through the entitlement service and the client shows whatever the
 * server reports. Nothing here is final. Tier names and limits are an
 * undecided sketch (decision D-W4), and there are no prices in this file.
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
