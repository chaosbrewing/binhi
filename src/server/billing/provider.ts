import type { PaidPlanId, SubscriptionStatus } from "../../core/plans.js";

/**
 * What every billing provider adapter reports, in BINHI's own words. The adapter reports "plan X, status,
 * period end", not the provider's mechanics. `status` is authoritative: the service applies it as given, so an
 * adapter must give a payment failure the status `past_due` and a cancellation the status `canceled`.
 * `id` is the provider's own event id and must be unique across everything the adapter will ever send (a
 * real adapter prefixes it with the provider's name if the provider's ids could collide with another's).
 */
export interface NormalizedEvent {
  id: string;
  type: "subscription.updated" | "payment.failed" | "payment.succeeded" | "subscription.canceled";
  userId: string;
  plan: PaidPlanId;
  status: SubscriptionStatus;
  periodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  providerCustomerId: string;
  providerSubscriptionId: string;
  occurredAt: Date;
}

export interface BillingProvider {
  readonly name: string;
  createCheckout(i: { userId: string; email: string; plan: PaidPlanId; successUrl: string; cancelUrl: string }): Promise<{ url: string }>;
  createPortal(i: { customerId: string; returnUrl: string }): Promise<{ url: string }>;
  cancelSubscription(providerSubscriptionId: string): Promise<void>;
  /** Checks the signature against the exact raw body, then returns the events in it. Throws `BadSignature`. */
  parseWebhook(rawBody: string, headers: Record<string, string | undefined>): NormalizedEvent[];
}

/** The signature is missing, malformed, out of date or does not match the body. The message never repeats the body or the signature. */
export class BadSignature extends Error {
  constructor(message = "The webhook signature is not valid") {
    super(message);
    this.name = "BadSignature";
  }
}

/** The body carried a valid signature but is not in the shape the adapter expects. The message never repeats the body. */
export class BadPayload extends Error {
  constructor(message = "The webhook body is not in the expected shape") {
    super(message);
    this.name = "BadPayload";
  }
}
