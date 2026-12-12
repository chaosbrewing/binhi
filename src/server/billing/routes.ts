import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AuthUser } from "../auth/session.js";
import type { Config } from "../config.js";
import type { EntitlementService } from "./entitlements.js";
import { BadPayload, BadSignature } from "./provider.js";
import type { ApplyResult, BillingService } from "./service.js";
import { HttpError, tooMany } from "../security/errors.js";
import type { RateLimiter } from "../security/rateLimit.js";
import { isDisclosureComplete, type PlanDisplayTable } from "../../core/plans.js";
import { termsRequiredError, type TermsService } from "../account/terms.js";

/** The webhook's body limit. Provider events are a few hundred bytes each; anything bigger is refused with 413. */
export const WEBHOOK_MAX_BYTES = 64 * 1024;
/** Webhook deliveries allowed per address in the window below. The limiter is the app's existing in-memory one (see app.ts). */
export const WEBHOOK_LIMIT = 120;
export const WEBHOOK_WINDOW_MS = 60 * 1000;

interface Deps {
  requireUser: (req: FastifyRequest) => AuthUser;
  entitlements: EntitlementService;
  billing: BillingService;
  /** Terms acceptance (Task 7). Optional so the desktop, which has no terms, keeps compiling; absent means never required. */
  terms?: Pick<TermsService, "required">;
  /**
   * Whether the account's email is verified (decision D-W9: no payment without it). Optional so the desktop keeps
   * compiling; the web app always passes it, and absent means checkout is not gated on it.
   */
  emailVerified?: (userId: string) => Promise<boolean>;
  config: Pick<Config, "billingEnabled" | "publicUrl">;
  /** The values shown before paying. Production passes PLAN_DISPLAY; only tests pass anything else. */
  display: PlanDisplayTable;
  webhookLimiter: RateLimiter;
  /** Counts and outcomes only: never a body, a signature, a secret, an email or an account id. */
  log: (message: string) => void;
}

const DISABLED = "Billing is not available.";
export const EMAIL_NOT_VERIFIED = "Paid plans need a verified email address. Link Google or Apple with this account's email on this page to verify it.";
const PROVIDER_FAILED = "We could not reach the payment provider. Nothing was charged. Try again later.";

const CheckoutBody = z.object({
  plan: z.enum(["plus", "pro"]),
  // Anything but the boolean true is "not confirmed", whatever else was sent.
  renewalConfirmed: z.unknown().optional(),
});

/** Header values as the provider adapter wants them: one string each. */
function plainHeaders(req: FastifyRequest): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(req.headers)) out[name] = Array.isArray(value) ? value.join(", ") : value;
  return out;
}

/**
 * Plan and usage, and (Task 6) checkout, the billing portal and the provider webhook. All of it except
 * `GET /api/account/plan` and the sign-in-only status answer stays off unless BINHI_BILLING_ENABLED is true.
 *
 * Return addresses are built here from the configured public URL (BINHI_PUBLIC_URL), never from the request
 * or anything the page sent, so a page cannot steer the provider's redirect. The webhook is the only thing that
 * changes a plan; the success address only brings the person back to the account page.
 */
export async function registerBillingRoutes(app: FastifyInstance, deps: Deps): Promise<void> {
  const { billing, config } = deps;
  const enabled = () => config.billingEnabled === true && billing.hasProvider;
  const returnTo = (suffix: string) => `${config.publicUrl}/account${suffix}`;

  app.get("/api/account/plan", async (req, reply) => {
    const user = deps.requireUser(req);
    const [{ plan, limits }, usage] = await Promise.all([deps.entitlements.limitsFor(user.id), deps.entitlements.usageFor(user.id)]);
    reply.header("Cache-Control", "no-store");
    return { plan, limits, usage };
  });

  // What the account page needs to decide whether to show "Change plan" and "Manage billing". Reads nothing while billing is off.
  app.get("/api/billing/status", async (req, reply) => {
    const user = deps.requireUser(req);
    reply.header("Cache-Control", "no-store");
    // `subscribed` lets the page offer "Change plan" only to an account without a live subscription. It is false
    // without reading anything while billing is off.
    const on = enabled();
    if (!on) return { enabled: false, subscribed: false };
    const [subscribed, emailVerified] = await Promise.all([billing.hasLiveSubscription(user.id), deps.emailVerified ? deps.emailVerified(user.id) : true]);
    return { enabled: true, subscribed, emailVerified };
  });

  app.post("/api/billing/checkout", async (req) => {
    if (!enabled()) throw new HttpError(403, "BILLING_DISABLED", DISABLED);
    const user = deps.requireUser(req);
    // With the legal pages published, checkout waits for the current terms. The portal does not: managing or cancelling
    // an existing subscription never depends on accepting new terms.
    if (deps.terms && (await deps.terms.required(user.id))) throw termsRequiredError();
    // D-W9: nothing is charged to an account whose email BINHI has not verified. The portal is not gated, so an
    // existing subscription can always be managed or cancelled.
    if (deps.emailVerified && !(await deps.emailVerified(user.id))) {
      throw new HttpError(403, "EMAIL_NOT_VERIFIED", EMAIL_NOT_VERIFIED);
    }
    const body = CheckoutBody.parse(req.body ?? {});
    // The page cannot show the person price, currency, tax and renewal period, so nothing may be started.
    if (!isDisclosureComplete(deps.display[body.plan])) {
      throw new HttpError(409, "DISCLOSURE_INCOMPLETE", "This plan cannot be bought yet. Its price and renewal details have not been published.");
    }
    if (body.renewalConfirmed !== true) {
      throw new HttpError(400, "RENEWAL_NOT_CONFIRMED", "Confirm that you understand the plan renews until you cancel before continuing to payment.");
    }
    // A second checkout would create a second subscription at the provider that BINHI's one row per account cannot
    // track, cancel on deletion, or tell apart from the first. Changing plan happens in the provider's portal.
    if (await billing.hasLiveSubscription(user.id)) {
      throw new HttpError(409, "ALREADY_SUBSCRIBED", "You already have a subscription. Use Manage billing to change your plan.");
    }
    let url: string;
    try {
      ({ url } = await billing.startCheckout({ userId: user.id, email: user.email, plan: body.plan, successUrl: returnTo("?billing=success"), cancelUrl: returnTo("?billing=cancelled") }));
    } catch {
      deps.log("billing checkout: provider failed");
      throw new HttpError(502, "BILLING_FAILED", PROVIDER_FAILED);
    }
    return { url: httpsOrFail(url, deps.log) };
  });

  app.post("/api/billing/portal", async (req) => {
    if (!enabled()) throw new HttpError(403, "BILLING_DISABLED", DISABLED);
    const user = deps.requireUser(req);
    let opened: { url: string } | null;
    try {
      opened = await billing.startPortal(user.id, returnTo(""));
    } catch {
      deps.log("billing portal: provider failed");
      throw new HttpError(502, "BILLING_FAILED", PROVIDER_FAILED);
    }
    if (!opened) throw new HttpError(409, "NO_SUBSCRIPTION", "You do not have a subscription to manage yet.");
    return { url: httpsOrFail(opened.url, deps.log) };
  });

  // The webhook lives in its own encapsulated scope so its raw-body parser reaches this one path and no other:
  // every other route keeps the JSON parsing it had. Hooks added to the app above (the CSRF check, the sign-in
  // lookup, the error handler) are inherited; this route is exempted from the CSRF header by its route config,
  // which the app's hook reads, and nothing else is.
  await app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser("*", { parseAs: "string", bodyLimit: WEBHOOK_MAX_BYTES }, (_req, body, done) => done(null, body));
    scope.post(
      "/api/billing/webhook",
      {
        bodyLimit: WEBHOOK_MAX_BYTES,
        config: { billingWebhook: true },
        // Before the body is read.
        onRequest: async (req) => {
          if (!deps.webhookLimiter.check(`webhook:${req.ip}`)) throw tooMany();
        },
      },
      async (req, reply) => {
        if (!enabled()) throw new HttpError(403, "BILLING_DISABLED", DISABLED);
        const raw = typeof req.body === "string" ? req.body : "";
        let events;
        try {
          events = billing.parseWebhook(raw, plainHeaders(req));
        } catch (e) {
          if (e instanceof BadSignature) {
            deps.log("billing webhook: rejected, signature not valid");
            throw new HttpError(400, "BAD_SIGNATURE", "The signature is not valid.");
          }
          if (e instanceof BadPayload) {
            deps.log("billing webhook: rejected, body not readable");
            throw new HttpError(400, "BAD_PAYLOAD", "The body could not be read.");
          }
          throw e;
        }
        const results: ApplyResult[] = [];
        for (const event of events) results.push(await billing.applyEvent(event));
        const tally = (what: string) => results.filter((r) => r === what).length;
        deps.log(`billing webhook: ${results.length} events, ${tally("applied")} applied, ${tally("duplicate")} duplicate, ${tally("stale")} stale, ${tally("unknown_user")} unknown account`);
        reply.header("Cache-Control", "no-store");
        return { results };
      },
    );
  });
}

/** A provider's address must be https; anything else (a script address, say) is never passed to the page. */
function httpsOrFail(url: string, log: (m: string) => void): string {
  try {
    if (new URL(url).protocol === "https:") return url;
  } catch {
    // fall through
  }
  log("billing: provider returned an address that is not https");
  throw new HttpError(502, "BILLING_FAILED", PROVIDER_FAILED);
}
