import { useEffect, useState } from "react";
import { api, ApiError } from "../api.js";
import { PLAN_DISPLAY, PLAN_LABELS, isDisclosureComplete, type PaidPlanId, type PlanDisplayTable } from "../../core/plans.js";

const PAID: readonly PaidPlanId[] = ["plus", "pro"];

/** Shown instead of "Change plan" while the account's email is not verified (D-W9). Matches the server's refusal. */
export const EMAIL_NOT_VERIFIED_HELP = "Paid plans need a verified email address. Link Google or Apple with this account's email on this page to verify it.";

/**
 * What to say when the person comes back from the payment page (`?billing=success|cancelled`).
 * It never claims a plan change: only the provider's confirmation, received by the server, changes a plan.
 */
export function returnNotice(key: string | null | undefined): string | null {
  if (key === "success") return "You are back from the payment page. Your plan changes only when the payment provider confirms the payment, which can take a short while. Refresh this page to see your current plan.";
  if (key === "cancelled") return "You left the payment page. Your plan has not changed.";
  return null;
}

/** Only an https address is ever followed. The server builds these, but the page does not rely on that. */
const isHttps = (url: unknown): url is string => {
  if (typeof url !== "string") return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
};

/**
 * The "Before you pay" panel. Every value comes from the display table it is given (PLAN_DISPLAY in the
 * app), never from this file. With any value missing it offers no payment at all. Nothing here starts a
 * payment: only the button, after the renewal box is ticked, asks the server for a payment page.
 */
export function BeforeYouPay({ plan, display, busy, error, onContinue, onBack }: {
  plan: PaidPlanId;
  display: PlanDisplayTable;
  busy: boolean;
  error: string | null;
  onContinue: () => void;
  onBack: () => void;
}) {
  const [understood, setUnderstood] = useState(false);
  const d = display[plan];
  const complete = isDisclosureComplete(d);
  return (
    <div aria-labelledby={`before-you-pay-${plan}`} role="group" className="before-you-pay">
      <h3 id={`before-you-pay-${plan}`}>Before you pay</h3>
      {!complete ? (
        <>
          <p className="muted">{PLAN_LABELS[plan]} is not available to buy yet. Its price and renewal details have not been set, so nothing can be charged.</p>
          <button type="button" className="btn" onClick={onBack}>Back</button>
        </>
      ) : (
        <>
          <dl className="kv">
            <dt>Plan</dt><dd>{PLAN_LABELS[plan]}</dd>
            <dt>Price</dt><dd>{d.price}</dd>
            <dt>Currency</dt><dd>{d.currency}</dd>
            <dt>Tax</dt><dd>{d.tax}</dd>
            <dt>Renews every</dt><dd>{d.period}</dd>
            <dt>How to cancel</dt><dd>Choose Manage billing on this page at any time. Cancelling stops future renewals.</dd>
          </dl>
          <label className="check-line">
            <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
            <span>{`I understand this renews every ${d.period} until I cancel`}</span>
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="row gap">
            <button type="button" className="btn" onClick={onBack}>Back</button>
            <button type="button" className="btn btn-primary" disabled={!understood || busy} onClick={onContinue}>{busy ? "Opening payment page…" : "Continue to payment"}</button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The billing part of the account page, drawn only when the server says billing is on. "Change plan"
 * opens the panel above; "Manage billing" asks the provider's portal address from the server.
 */
export function BillingSection({ display = PLAN_DISPLAY, navigate = (url: string) => window.location.assign(url), notice = null, subscribed = false, emailVerified = true }: {
  display?: PlanDisplayTable;
  navigate?: (url: string) => void;
  notice?: string | null;
  /** True when the account already has an active or past-due subscription: plan changes then go through Manage billing only. */
  subscribed?: boolean;
  /** False when the account's email is not verified: no plan can be bought (D-W9), and the page says how to verify. */
  emailVerified?: boolean;
}) {
  // The server may say "already subscribed" to a checkout the page thought was fine (another tab, a late webhook).
  const [alreadySubscribed, setAlreadySubscribed] = useState(false);
  const [planMessage, setPlanMessage] = useState<string | null>(null);
  const hasSubscription = subscribed || alreadySubscribed;
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<PaidPlanId>("plus");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [portalError, setPortalError] = useState<string | null>(null);

  const go = async (call: () => Promise<{ url: string }>, fail: (m: string) => void, onRefused?: (err: ApiError) => boolean) => {
    setBusy(true);
    fail("");
    try {
      const { url } = await call();
      if (!isHttps(url)) {
        fail("We could not open the payment page. Nothing was charged. Please try again later.");
        return;
      }
      navigate(url);
    } catch (err) {
      if (err instanceof ApiError && onRefused?.(err)) return;
      fail(err instanceof ApiError ? err.message : "We could not open the payment page. Nothing was charged. Please try again later.");
    } finally {
      setBusy(false);
    }
  };

  const message = returnNotice(notice);
  return (
    <section aria-labelledby="billing-heading">
      <h2 id="billing-heading">Billing</h2>
      {message && <p className="muted" role="status">{message}</p>}
      {hasSubscription && <p className="muted">You have a subscription. Use Manage billing to change your plan or cancel.</p>}
      <div className="row gap">
        {!hasSubscription && emailVerified && <button type="button" className="btn" aria-expanded={open} onClick={() => { setOpen((v) => !v); setError(null); }}>Change plan</button>}
        <button type="button" className="btn" disabled={busy} onClick={() => void go(() => api.portal(), (m) => setPortalError(m || null))}>Manage billing</button>
      </div>
      {!hasSubscription && !emailVerified && <p className="muted">{EMAIL_NOT_VERIFIED_HELP}</p>}
      {portalError && <p className="form-error" role="alert">{portalError}</p>}
      {planMessage && <p className="form-error" role="alert">{planMessage}</p>}
      {open && !hasSubscription && emailVerified && (
        <>
          <fieldset>
            <legend>Choose a plan</legend>
            {PAID.map((id) => (
              <label key={id} className="check-line">
                <input type="radio" name="billing-plan" value={id} checked={plan === id} onChange={() => { setPlan(id); setError(null); }} />
                <span>{PLAN_LABELS[id]}</span>
              </label>
            ))}
          </fieldset>
          <BeforeYouPay
            key={plan}
            plan={plan}
            display={display}
            busy={busy}
            error={error}
            onBack={() => { setOpen(false); setError(null); }}
            onContinue={() => void go(() => api.checkout(plan, true), (m) => setError(m || null), (err) => {
              if (err.code !== "ALREADY_SUBSCRIBED") return false;
              setAlreadySubscribed(true);
              setOpen(false);
              setError(null);
              setPlanMessage(err.message);
              return true;
            })}
          />
        </>
      )}
    </section>
  );
}

/**
 * Asks the server once whether billing is on and draws the section only if it says yes. Anything else
 * (billing off, signed out, a failure) draws nothing and says nothing, so with billing off the account
 * page is exactly what it was before.
 */
export function BillingGate({ notice = null, display, navigate }: { notice?: string | null; display?: PlanDisplayTable; navigate?: (url: string) => void }) {
  const [state, setState] = useState<{ enabled: boolean; subscribed: boolean; emailVerified: boolean }>({ enabled: false, subscribed: true, emailVerified: false });
  useEffect(() => {
    let live = true;
    // "Change plan" needs an explicit `subscribed: false`; a missing answer leaves only Manage billing.
    api.billingStatus().then((r) => { if (live) setState({ enabled: r?.enabled === true, subscribed: r?.subscribed !== false, emailVerified: r?.emailVerified === true }); }, () => { if (live) setState({ enabled: false, subscribed: true, emailVerified: false }); });
    return () => { live = false; };
  }, []);
  return state.enabled ? <BillingSection notice={notice} display={display} navigate={navigate} subscribed={state.subscribed} emailVerified={state.emailVerified} /> : null;
}
