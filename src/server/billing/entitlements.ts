import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import type { Config } from "../config.js";
import { projects, sites, subscriptions, users } from "../db/schema.js";
import { PLANS, effectiveLimits, type PaidPlanId, type PlanId, type PlanInput, type PlanLimits, type SubscriptionStatus } from "../../core/plans.js";

const PAID_PLANS: readonly string[] = ["plus", "pro"];
const STATUSES: readonly string[] = ["active", "past_due", "canceled"];

/**
 * Turns an account into its plan and limits. The only reader of the subscription row for limit
 * purposes. It decides nothing itself: `effectiveLimits` (which uses `resolvePlan` for the plan) holds the rule,
 * this class supplies its inputs (the account's created_at, its subscription row and the current time). An account
 * from before the cutoff never gets a limit below legacy's, whatever plan it pays for.
 *
 * Limits only ever block creating something new. Nothing here deletes, hides or locks what an
 * account already has, so a plan that ends or shrinks leaves every existing item openable,
 * editable, publishable and exportable.
 */
export class EntitlementService {
  constructor(
    private readonly db: Db,
    private readonly config: Pick<Config, "plansEnforced" | "plansCutoff">,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async limitsFor(userId: string): Promise<{ plan: PlanId; limits: PlanLimits }> {
    // While enforcement is off every account is legacy, whatever the database says, so the database is
    // not read at all: shipping this changes nothing, and a schema without the subscriptions table still works.
    if (this.config.plansEnforced !== true) return { plan: "legacy", limits: { ...PLANS.legacy } };
    const rows = await this.db
      .select({ createdAt: users.createdAt, plan: subscriptions.plan, status: subscriptions.status, pastDueSince: subscriptions.pastDueSince })
      .from(users)
      .leftJoin(subscriptions, eq(subscriptions.userId, users.id))
      .where(eq(users.id, userId))
      .limit(1);
    const row = rows[0];
    const now = this.clock();
    const input: PlanInput = {
      enforced: true,
      cutoff: this.config.plansCutoff ?? null,
      // An account that cannot be found has no history to protect; it is treated as new.
      userCreatedAt: row?.createdAt ?? now,
      now,
      // A row with a plan or status this code does not know is ignored, so the account is treated by its age.
      subscription: row?.plan && row.status && PAID_PLANS.includes(row.plan) && STATUSES.includes(row.status)
        ? { plan: row.plan as PaidPlanId, status: row.status as SubscriptionStatus, pastDueSince: row.pastDueSince ?? null }
        : null,
    };
    return effectiveLimits(input);
  }

  /** What the account holds now, counted the same way the creation checks count it (not deleted). */
  async usageFor(userId: string): Promise<{ sites: number; projects: number }> {
    const [siteRows, projectRows] = await Promise.all([
      this.db.select({ n: sql<number>`count(*)::int` }).from(sites).where(and(eq(sites.ownerId, userId), isNull(sites.deletedAt))),
      this.db.select({ n: sql<number>`count(*)::int` }).from(projects).where(and(eq(projects.ownerId, userId), isNull(projects.deletedAt))),
    ]);
    return { sites: siteRows[0]?.n ?? 0, projects: projectRows[0]?.n ?? 0 };
  }
}
