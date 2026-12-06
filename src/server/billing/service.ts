import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { billingEvents, subscriptions, users } from "../db/schema.js";
import { newId } from "../../core/ids.js";
import type { PaidPlanId } from "../../core/plans.js";
import type { BillingProvider, NormalizedEvent } from "./provider.js";

export type ApplyResult = "applied" | "duplicate" | "stale" | "unknown_user";

/**
 * What the provider tells BINHI, applied to the account's subscription row. Plan state changes only here, on a
 * verified webhook event; nothing the browser does can change a plan.
 *
 * `applyEvent` is safe when the same event is delivered twice, when events arrive out of order, and when
 * deliveries run at the same moment in several processes. It runs in one transaction:
 *
 * 1. Insert the provider's event id. The id has a unique index, so of any number of concurrent inserts of one id
 *    exactly one wins and the others get no row back: `duplicate`.
 * 2. Read the account `FOR SHARE`. A missing or deleted account is `unknown_user` (the event is still recorded as
 *    received). The share lock makes a deletion that has started finish first, so the check and the write below see
 *    one account state; the deletion's update waits for this transaction otherwise.
 * 3. One atomic upsert whose update branch carries `WHERE last_event_at IS NULL OR last_event_at < new time`. The
 *    database locks the row and tests that condition against its newest committed version, so of two concurrent
 *    events the older one can never overwrite the newer one, in either arrival order. No row back is `stale`. An event
 *    at exactly the time of the last one is stale too: only a strictly later time is applied.
 * 4. Mark the event processed.
 *
 * If anything throws, the transaction rolls back, the event id is not stored, and the provider's retry applies it.
 *
 * `past_due_since` is the time of the first failed payment (the event's own time, not the delivery time): set when the
 * status first becomes past due, kept on every later failure, cleared when the status is active again. A cancellation
 * leaves it as it was, and a failure after a cancellation starts a new one.
 */
export class BillingService {
  constructor(
    private readonly db: Db,
    private readonly provider: BillingProvider | null,
  ) {}

  /** True when a provider is configured, so a subscription can be created, managed and cancelled through it. */
  get hasProvider(): boolean {
    return this.provider !== null;
  }

  /** Checks the signature against the exact raw body and returns the events in it. Throws BadSignature or BadPayload. */
  parseWebhook(rawBody: string, headers: Record<string, string | undefined>): NormalizedEvent[] {
    return this.need().parseWebhook(rawBody, headers);
  }

  async applyEvent(e: NormalizedEvent): Promise<ApplyResult> {
    return this.db.transaction(async (tx) => {
      const eventId = newId("bev");
      const inserted = await tx
        .insert(billingEvents)
        .values({ id: eventId, providerEventId: e.id, type: e.type })
        .onConflictDoNothing({ target: billingEvents.providerEventId })
        .returning({ id: billingEvents.id });
      if (inserted.length === 0) return "duplicate";

      const owner = await tx.select({ id: users.id }).from(users).where(and(eq(users.id, e.userId), isNull(users.deletedAt))).limit(1).for("share");
      if (owner.length === 0) return "unknown_user";

      const at = e.occurredAt.toISOString();
      const written = await tx
        .insert(subscriptions)
        .values({
          id: newId("sub"),
          userId: e.userId,
          plan: e.plan,
          status: e.status,
          provider: this.provider?.name ?? null,
          providerCustomerId: e.providerCustomerId,
          providerSubscriptionId: e.providerSubscriptionId,
          currentPeriodEnd: e.periodEnd,
          cancelAtPeriodEnd: e.cancelAtPeriodEnd,
          pastDueSince: e.status === "past_due" ? e.occurredAt : null,
          lastEventAt: e.occurredAt,
        })
        .onConflictDoUpdate({
          target: subscriptions.userId,
          set: {
            plan: sql`excluded.plan`,
            status: sql`excluded.status`,
            provider: sql`excluded.provider`,
            providerCustomerId: sql`excluded.provider_customer_id`,
            providerSubscriptionId: sql`excluded.provider_subscription_id`,
            currentPeriodEnd: sql`excluded.current_period_end`,
            cancelAtPeriodEnd: sql`excluded.cancel_at_period_end`,
            pastDueSince: sql`case
              when excluded.status = 'active' then null
              when excluded.status = 'past_due' then (case when binhi_subscriptions.status = 'past_due' and binhi_subscriptions.past_due_since is not null then binhi_subscriptions.past_due_since else excluded.past_due_since end)
              else binhi_subscriptions.past_due_since end`,
            lastEventAt: sql`excluded.last_event_at`,
            updatedAt: sql`now()`,
          },
          setWhere: sql`binhi_subscriptions.last_event_at is null or binhi_subscriptions.last_event_at < ${at}::timestamptz`,
        })
        .returning({ id: subscriptions.id });
      if (written.length === 0) return "stale";

      await tx.update(billingEvents).set({ processedAt: new Date() }).where(eq(billingEvents.id, eventId));
      return "applied";
    });
  }

  /** The ids needed to manage or cancel an account's subscription at the provider, or null when it has none. */
  async subscriptionFor(userId: string): Promise<{ providerCustomerId: string | null; providerSubscriptionId: string | null; status: string; plan: string } | null> {
    const [row] = await this.db
      .select({ providerCustomerId: subscriptions.providerCustomerId, providerSubscriptionId: subscriptions.providerSubscriptionId, status: subscriptions.status, plan: subscriptions.plan })
      .from(subscriptions)
      .where(eq(subscriptions.userId, userId))
      .limit(1);
    return row ?? null;
  }

  /**
   * True when the account's subscription row is `active` or `past_due`: the person is still subscribed (or owes a
   * payment) and plan changes go through the provider's portal, not through a second checkout. A `canceled` row or no
   * row means a checkout may start.
   */
  async hasLiveSubscription(userId: string): Promise<boolean> {
    const row = await this.subscriptionFor(userId);
    return row !== null && (row.status === "active" || row.status === "past_due");
  }

  async startCheckout(i: { userId: string; email: string; plan: PaidPlanId; successUrl: string; cancelUrl: string }): Promise<{ url: string }> {
    return this.need().createCheckout(i);
  }

  /** The provider's page to change the card or cancel, or null when the account has no customer at the provider. */
  async startPortal(userId: string, returnUrl: string): Promise<{ url: string } | null> {
    const sub = await this.subscriptionFor(userId);
    if (!sub?.providerCustomerId) return null;
    return this.need().createPortal({ customerId: sub.providerCustomerId, returnUrl });
  }

  /**
   * Cancels the account's subscription at the provider, for account deletion. Does nothing, and returns false, when
   * no provider is configured, the account has no subscription with a provider id, or the subscription is already
   * canceled (there is nothing left to cancel). Throws whatever the provider throws, so the caller can stop.
   * The subscription row is not touched: billing records are kept.
   */
  async cancelForDeletion(userId: string): Promise<boolean> {
    if (!this.provider) return false;
    const sub = await this.subscriptionFor(userId);
    if (!sub?.providerSubscriptionId || sub.status === "canceled") return false;
    await this.provider.cancelSubscription(sub.providerSubscriptionId);
    return true;
  }

  private need(): BillingProvider {
    if (!this.provider) throw new Error("No billing provider is configured");
    return this.provider;
  }
}
