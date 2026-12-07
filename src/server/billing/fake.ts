import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { PaidPlanId } from "../../core/plans.js";
import { BadPayload, BadSignature, type BillingProvider, type NormalizedEvent } from "./provider.js";

/**
 * A billing provider that talks to nothing. For tests and local development only: the configuration refuses it
 * in production. This secret is a fixed, public test constant; it protects nothing and must never be used as a
 * real one, and no production code path reads it except through this class.
 */
export const FAKE_WEBHOOK_SECRET = "binhi-fake-provider-test-secret-never-for-production";
export const FAKE_SIGNATURE_HEADER = "x-fake-signature";
/** A signature whose timestamp is further than this from now, in either direction, is refused. */
export const FAKE_TOLERANCE_MS = 5 * 60 * 1000;

const SIGNATURE = /^t=(\d{1,15}),v1=([0-9a-f]{64})$/;
const TYPES = ["subscription.updated", "payment.failed", "payment.succeeded", "subscription.canceled"] as const;
const STATUS_OF: Record<NormalizedEvent["type"], NormalizedEvent["status"]> = {
  "subscription.updated": "active",
  "payment.succeeded": "active",
  "payment.failed": "past_due",
  "subscription.canceled": "canceled",
};

const Instant = z.string().datetime({ offset: true });
const Wire = z.object({
  events: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        type: z.enum(TYPES),
        userId: z.string().min(1).max(100),
        plan: z.enum(["plus", "pro"]),
        status: z.enum(["active", "past_due", "canceled"]),
        periodEnd: Instant.nullable(),
        cancelAtPeriodEnd: z.boolean(),
        providerCustomerId: z.string().min(1).max(200),
        providerSubscriptionId: z.string().min(1).max(200),
        occurredAt: Instant,
      }),
    )
    .max(100),
});

export interface FakeProviderOptions {
  /** Defaults to the fixed test secret. Tests pass another to prove a wrong secret is refused. */
  secret?: string;
  /** Defaults to the real clock. Tests pass a fixed one. */
  now?: () => number;
}

export interface SignOptions {
  timestamp?: number;
  secret?: string;
}

const short = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12);

export class FakeProvider implements BillingProvider {
  readonly name = "fake";
  /** What this instance was asked, in order, so a test can see whether and how it was called. */
  readonly checkouts: { userId: string; email: string; plan: PaidPlanId; successUrl: string; cancelUrl: string }[] = [];
  readonly portals: { customerId: string; returnUrl: string }[] = [];
  readonly cancellations: string[] = [];
  private readonly secret: string;
  private readonly now: () => number;

  constructor(options: FakeProviderOptions = {}) {
    this.secret = options.secret ?? FAKE_WEBHOOK_SECRET;
    this.now = options.now ?? Date.now;
  }

  async createCheckout(i: { userId: string; email: string; plan: PaidPlanId; successUrl: string; cancelUrl: string }): Promise<{ url: string }> {
    this.checkouts.push({ ...i });
    // `.invalid` never resolves. The address carries the plan, the opaque account id and the return addresses, never the email.
    const query = new URLSearchParams({ plan: i.plan, ref: i.userId, success: i.successUrl, cancel: i.cancelUrl });
    return { url: `https://fake-billing.invalid/checkout?${query}` };
  }

  async createPortal(i: { customerId: string; returnUrl: string }): Promise<{ url: string }> {
    this.portals.push({ ...i });
    return { url: `https://fake-billing.invalid/portal?${new URLSearchParams({ customer: i.customerId, return: i.returnUrl })}` };
  }

  async cancelSubscription(providerSubscriptionId: string): Promise<void> {
    this.cancellations.push(providerSubscriptionId);
  }

  parseWebhook(rawBody: string, headers: Record<string, string | undefined>): NormalizedEvent[] {
    this.verify(rawBody, headers);
    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      throw new BadPayload();
    }
    const parsed = Wire.safeParse(json);
    if (!parsed.success) throw new BadPayload();
    return parsed.data.events.map((e) => ({ ...e, periodEnd: e.periodEnd === null ? null : new Date(e.periodEnd), occurredAt: new Date(e.occurredAt) }));
  }

  /** The signature header for a body, as a provider would send it. */
  sign(rawBody: string, options: SignOptions = {}): Record<string, string> {
    const t = options.timestamp ?? this.now();
    const v1 = createHmac("sha256", options.secret ?? this.secret).update(`${t}.${rawBody}`).digest("hex");
    return { [FAKE_SIGNATURE_HEADER]: `t=${t},v1=${v1}` };
  }

  /** A complete event of one type, with defaults a test can override. */
  event(type: NormalizedEvent["type"], f: Partial<Omit<NormalizedEvent, "type">> & { userId: string }): NormalizedEvent {
    const occurredAt = f.occurredAt ?? new Date(this.now());
    return {
      id: f.id ?? `fake_evt_${randomUUID()}`,
      type,
      userId: f.userId,
      plan: f.plan ?? "plus",
      status: f.status ?? STATUS_OF[type],
      periodEnd: f.periodEnd === undefined ? new Date(occurredAt.getTime() + 30 * 24 * 60 * 60 * 1000) : f.periodEnd,
      cancelAtPeriodEnd: f.cancelAtPeriodEnd ?? false,
      providerCustomerId: f.providerCustomerId ?? `fake_cus_${short(f.userId)}`,
      providerSubscriptionId: f.providerSubscriptionId ?? `fake_sub_${short(f.userId)}`,
      occurredAt,
    };
  }

  /** The body and signature headers for these events: what the provider would post to the webhook. */
  signedBody(events: NormalizedEvent[], options: SignOptions = {}): { body: string; headers: Record<string, string> } {
    const body = JSON.stringify({ events: events.map((e) => ({ ...e, periodEnd: e.periodEnd?.toISOString() ?? null, occurredAt: e.occurredAt.toISOString() })) });
    return { body, headers: this.sign(body, options) };
  }

  /** One event of one type, signed. */
  emit(type: NormalizedEvent["type"], f: Partial<Omit<NormalizedEvent, "type">> & { userId: string }, options: SignOptions = {}): { body: string; headers: Record<string, string> } {
    return this.signedBody([this.event(type, f)], options);
  }

  private verify(rawBody: string, headers: Record<string, string | undefined>): void {
    const name = Object.keys(headers).find((k) => k.toLowerCase() === FAKE_SIGNATURE_HEADER);
    const value = name ? headers[name] : undefined;
    const m = value ? SIGNATURE.exec(value) : null;
    if (!m) throw new BadSignature();
    const t = Number(m[1]);
    if (Math.abs(this.now() - t) > FAKE_TOLERANCE_MS) throw new BadSignature();
    const expected = createHmac("sha256", this.secret).update(`${t}.${rawBody}`).digest();
    const given = Buffer.from(m[2]!, "hex");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new BadSignature();
  }
}
