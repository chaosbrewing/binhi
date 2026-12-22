// @vitest-environment jsdom
/**
 * The account page billing section (Task 6, step 4). The display values here are TEST fixtures
 * passed in as props. They are not prices and the production table (PLAN_DISPLAY) stays all null.
 */
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const checkout = vi.fn();
const portal = vi.fn();
const billingStatus = vi.fn();
vi.mock("../../src/client/api.js", () => ({
  api: { billingStatus: (...a: unknown[]) => billingStatus(...a), checkout: (...a: unknown[]) => checkout(...a), portal: (...a: unknown[]) => portal(...a) },
  ApiError: class ApiError extends Error {
    constructor(public status: number, public code: string, message: string, public details?: unknown) {
      super(message);
    }
  },
}));

import { ApiError } from "../../src/client/api.js";
import { BeforeYouPay, BillingGate, BillingSection, EMAIL_NOT_VERIFIED_HELP, returnNotice } from "../../src/client/billing/BillingSection.js";
import { PLAN_DISPLAY, type PlanDisplayTable } from "../../src/core/plans.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FIXTURE: PlanDisplayTable = {
  plus: { price: "TEST-PRICE-PLUS", currency: "TEST-CUR", tax: "TEST-TAX-NOTE", period: "TEST-PERIOD" },
  pro: { price: "TEST-PRICE-PRO", currency: "TEST-CUR", tax: "TEST-TAX-NOTE", period: "TEST-PERIOD-PRO" },
};
const WITH_HOLE: PlanDisplayTable = { ...FIXTURE, plus: { ...FIXTURE.plus, tax: null } };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  checkout.mockReset();
  portal.mockReset();
  billingStatus.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = (node: ReturnType<typeof createElement>) => act(() => root.render(node));
const q = <T extends Element>(sel: string) => host.querySelector<T>(sel);
const byText = (tag: string, text: string) => [...host.querySelectorAll<HTMLElement>(tag)].find((e) => e.textContent?.trim() === text);
const click = (el: Element | null | undefined) => act(() => { (el as HTMLElement).click(); });
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe("Before you pay panel", () => {
  const panel = (display = FIXTURE, extra: Record<string, unknown> = {}) =>
    render(createElement(BeforeYouPay, { plan: "plus", display, busy: false, error: null, onContinue: () => undefined, onBack: () => undefined, ...extra }));

  it("shows price, currency, tax, renewal period and how to cancel, from the table it is given", () => {
    panel();
    const text = host.textContent ?? "";
    for (const v of ["TEST-PRICE-PLUS", "TEST-CUR", "TEST-TAX-NOTE", "TEST-PERIOD"]) expect(text).toContain(v);
    expect(text).toMatch(/cancel/i);
    expect(q("h3")?.textContent).toBe("Before you pay");
  });

  it("keeps Continue to payment disabled until the renewal box is ticked, and again when it is cleared", () => {
    const onContinue = vi.fn();
    panel(FIXTURE, { onContinue });
    const box = q<HTMLInputElement>('input[type="checkbox"]')!;
    const go = byText("button", "Continue to payment") as HTMLButtonElement;
    expect(box.checked).toBe(false);
    expect(go.disabled).toBe(true);
    click(go);
    expect(onContinue).not.toHaveBeenCalled();
    click(box);
    expect(box.checked).toBe(true);
    expect(go.disabled).toBe(false);
    click(box);
    expect(go.disabled).toBe(true);
    click(box);
    click(go);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it("words the checkbox exactly as the brief says, with the period from the table", () => {
    panel();
    const label = q("label")!;
    expect(label.textContent).toBe("I understand this renews every TEST-PERIOD until I cancel");
    expect(label.querySelector('input[type="checkbox"]')).not.toBeNull();
  });

  it("offers no payment while any field is missing, and says so plainly", () => {
    panel(WITH_HOLE);
    expect(byText("button", "Continue to payment")).toBeUndefined();
    expect(q('input[type="checkbox"]')).toBeNull();
    expect(host.textContent).toMatch(/not available|cannot be bought|not available to buy/i);
  });

  it("shows the shipped prices: Plus $9 a month in US dollars, with tax added at checkout", () => {
    panel(PLAN_DISPLAY);
    const text = host.textContent ?? "";
    expect(text).toContain("$9");
    expect(text).toContain("USD (US dollars)");
    expect(text).toContain("added at checkout");
    expect(text).toContain("I understand this renews every month until I cancel");
    expect(byText("button", "Continue to payment")).toBeDefined();
  });

  it("offers no payment when a field is missing", () => {
    panel({ ...PLAN_DISPLAY, plus: { ...PLAN_DISPLAY.plus, price: null } });
    expect(byText("button", "Continue to payment")).toBeUndefined();
    expect(q('input[type="checkbox"]')).toBeNull();
  });

  it("disables Continue while a request is running and shows an error plainly", () => {
    panel(FIXTURE, { busy: true, error: "Something plain went wrong." });
    click(q('input[type="checkbox"]'));
    expect((byText("button", "Continue to payment") ?? byText("button", "Opening payment page…")) as HTMLButtonElement).toHaveProperty("disabled", true);
    expect(q('[role="alert"]')?.textContent).toBe("Something plain went wrong.");
  });
});

describe("Billing section", () => {
  const section = (extra: Record<string, unknown> = {}) =>
    render(createElement(BillingSection, { display: FIXTURE, navigate: vi.fn(), notice: null, ...extra }));

  it("shows Change plan and Manage billing, and no panel until Change plan is pressed", () => {
    section();
    expect(byText("button", "Change plan")).toBeDefined();
    expect(byText("button", "Manage billing")).toBeDefined();
    expect(q("h3")).toBeNull();
    click(byText("button", "Change plan"));
    expect(q("h3")?.textContent).toBe("Before you pay");
  });

  it("sends renewalConfirmed true with the chosen plan and goes only to the https address it is given", async () => {
    const navigate = vi.fn();
    checkout.mockResolvedValue({ url: "https://fake-billing.invalid/pay/1" });
    section({ navigate });
    click(byText("button", "Change plan"));
    click(q('input[type="radio"][value="pro"]'));
    expect(host.textContent).toContain("TEST-PRICE-PRO");
    expect(checkout).not.toHaveBeenCalled();
    click(q('input[type="checkbox"]'));
    click(byText("button", "Continue to payment"));
    await flush();
    expect(checkout).toHaveBeenCalledTimes(1);
    expect(checkout).toHaveBeenCalledWith("pro", true);
    expect(navigate).toHaveBeenCalledWith("https://fake-billing.invalid/pay/1");
  });

  it("clears the tick when the plan changes, so each plan needs its own confirmation", () => {
    section();
    click(byText("button", "Change plan"));
    click(q('input[type="checkbox"]'));
    expect(q<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true);
    click(q('input[type="radio"][value="pro"]'));
    expect(q<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
    expect((byText("button", "Continue to payment") as HTMLButtonElement).disabled).toBe(true);
  });

  it.each(["http://fake-billing.invalid/x", "javascript:alert(1)", "/relative", ""])("does not follow an address that is not https: %s", async (url) => {
    const navigate = vi.fn();
    checkout.mockResolvedValue({ url });
    section({ navigate });
    click(byText("button", "Change plan"));
    click(q('input[type="checkbox"]'));
    click(byText("button", "Continue to payment"));
    await flush();
    expect(navigate).not.toHaveBeenCalled();
    expect(q('[role="alert"]')?.textContent).toMatch(/could not/i);
  });

  it("shows the server's plain message when checkout is refused, and does not navigate", async () => {
    const navigate = vi.fn();
    checkout.mockRejectedValue(new ApiError(409, "DISCLOSURE_INCOMPLETE", "This plan cannot be bought yet."));
    section({ navigate });
    click(byText("button", "Change plan"));
    click(q('input[type="checkbox"]'));
    click(byText("button", "Continue to payment"));
    await flush();
    expect(q('[role="alert"]')?.textContent).toBe("This plan cannot be bought yet.");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("Manage billing opens the portal address, and shows the message when there is no subscription", async () => {
    const navigate = vi.fn();
    portal.mockResolvedValueOnce({ url: "https://fake-billing.invalid/portal/1" });
    section({ navigate });
    click(byText("button", "Manage billing"));
    await flush();
    expect(portal).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith("https://fake-billing.invalid/portal/1");
    portal.mockRejectedValueOnce(new ApiError(409, "NO_SUBSCRIPTION", "You do not have a subscription to manage yet."));
    click(byText("button", "Manage billing"));
    await flush();
    expect(q('[role="alert"]')?.textContent).toBe("You do not have a subscription to manage yet.");
  });
});

describe("Billing section for an account that already has a subscription (fix round 1)", () => {
  it("offers only Manage billing: no Change plan, no panel, no radio, no checkbox", () => {
    render(createElement(BillingSection, { display: FIXTURE, navigate: vi.fn(), notice: null, subscribed: true }));
    expect(byText("button", "Change plan")).toBeUndefined();
    expect(byText("button", "Manage billing")).toBeDefined();
    expect(q("h3")).toBeNull();
    expect(q('input[type="radio"]')).toBeNull();
    expect(q('input[type="checkbox"]')).toBeNull();
    expect(host.textContent).toMatch(/Manage billing/);
    expect(host.textContent).toMatch(/change your plan/i);
  });

  it("still opens the portal from Manage billing", async () => {
    const navigate = vi.fn();
    portal.mockResolvedValue({ url: "https://fake-billing.invalid/portal/2" });
    render(createElement(BillingSection, { display: FIXTURE, navigate, notice: null, subscribed: true }));
    click(byText("button", "Manage billing"));
    await flush();
    expect(navigate).toHaveBeenCalledWith("https://fake-billing.invalid/portal/2");
  });

  it("an account without a subscription keeps the Change plan behaviour", () => {
    render(createElement(BillingSection, { display: FIXTURE, navigate: vi.fn(), notice: null, subscribed: false }));
    expect(byText("button", "Change plan")).toBeDefined();
    click(byText("button", "Change plan"));
    expect(q("h3")?.textContent).toBe("Before you pay");
    expect((byText("button", "Continue to payment") as HTMLButtonElement).disabled).toBe(true);
  });

  it("on 409 ALREADY_SUBSCRIBED shows the plain message, does not redirect, and takes Change plan away", async () => {
    const navigate = vi.fn();
    const message = "You already have a subscription. Use Manage billing to change your plan.";
    checkout.mockRejectedValue(new ApiError(409, "ALREADY_SUBSCRIBED", message));
    render(createElement(BillingSection, { display: FIXTURE, navigate, notice: null, subscribed: false }));
    click(byText("button", "Change plan"));
    click(q('input[type="checkbox"]'));
    click(byText("button", "Continue to payment"));
    await flush();
    expect(navigate).not.toHaveBeenCalled();
    expect(q('[role="alert"]')?.textContent).toBe(message);
    expect(byText("button", "Change plan")).toBeUndefined();
    expect(q("h3")).toBeNull();
    expect(byText("button", "Manage billing")).toBeDefined();
  });
});

describe("Billing gate and the subscribed answer", () => {
  const gate = () => render(createElement(BillingGate, { display: FIXTURE, navigate: vi.fn() }));

  it("hides Change plan and keeps Manage billing when the server says subscribed", async () => {
    billingStatus.mockResolvedValue({ enabled: true, subscribed: true });
    gate();
    await flush();
    expect(byText("button", "Change plan")).toBeUndefined();
    expect(byText("button", "Manage billing")).toBeDefined();
  });

  it("shows Change plan only when the server says subscribed is false: a missing answer hides it", async () => {
    billingStatus.mockResolvedValue({ enabled: true });
    gate();
    await flush();
    expect(byText("button", "Change plan")).toBeUndefined();
    expect(byText("button", "Manage billing")).toBeDefined();
  });

  it("shows Change plan for an unsubscribed account", async () => {
    billingStatus.mockResolvedValue({ enabled: true, subscribed: false, emailVerified: true });
    gate();
    await flush();
    expect(byText("button", "Change plan")).toBeDefined();
  });
});

describe("Email verification before paying (D-W9)", () => {
  const gate = () => render(createElement(BillingGate, { display: FIXTURE, navigate: vi.fn() }));
  it("offers no Change plan to an unverified account and says how to verify; Manage billing stays", async () => {
    billingStatus.mockResolvedValue({ enabled: true, subscribed: false, emailVerified: false });
    gate();
    await flush();
    expect(byText("button", "Change plan")).toBeUndefined();
    expect(byText("button", "Manage billing")).toBeDefined();
    expect(host.textContent).toContain(EMAIL_NOT_VERIFIED_HELP);
  });

  it("treats a missing answer as unverified", async () => {
    billingStatus.mockResolvedValue({ enabled: true, subscribed: false });
    gate();
    await flush();
    expect(byText("button", "Change plan")).toBeUndefined();
  });
});

describe("Coming back from the payment page", () => {
  it("never says the plan has changed: only the provider's confirmation changes it", () => {
    for (const key of ["success", "cancelled"] as const) {
      const text = returnNotice(key) ?? "";
      expect(text.length).toBeGreaterThan(0);
      expect(text).not.toMatch(/now (on|have)|upgraded|is active|you are (now )?on/i);
    }
    expect(returnNotice("success")).toMatch(/confirm/i);
    expect(returnNotice("cancelled")).toMatch(/not changed|unchanged/i);
    expect(returnNotice(null)).toBeNull();
    expect(returnNotice("anything-else")).toBeNull();
  });

  it("shows the notice as a status message", () => {
    const html = renderToStaticMarkup(createElement(BillingSection, { display: FIXTURE, navigate: () => undefined, notice: "success" }));
    expect(html).toContain('role="status"');
    expect(html).toContain(returnNotice("success")!);
  });
});

describe("Billing gate on the account page", () => {
  const gate = () => render(createElement(BillingGate, { display: FIXTURE, navigate: vi.fn() }));

  it("draws the section only when the server says billing is enabled", async () => {
    billingStatus.mockResolvedValue({ enabled: true, subscribed: false, emailVerified: true });
    gate();
    await flush();
    expect(billingStatus).toHaveBeenCalledTimes(1);
    expect(byText("button", "Change plan")).toBeDefined();
    expect(byText("button", "Manage billing")).toBeDefined();
  });

  it("draws nothing at all, not even an empty section, when billing is off", async () => {
    billingStatus.mockResolvedValue({ enabled: false });
    gate();
    await flush();
    expect(host.innerHTML).toBe("");
  });

  it.each([
    ["signed out (401)", () => Promise.reject(new ApiError(401, "UNAUTHENTICATED", "Sign in"))],
    ["offline", () => Promise.reject(new ApiError(0, "OFFLINE", "offline"))],
    ["an odd answer", () => Promise.resolve({ enabled: "yes" })],
    ["no answer body", () => Promise.resolve(null as unknown as { enabled: boolean })],
  ])("draws nothing, with no error shown or logged, when the answer is %s", async (_name, answer) => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    billingStatus.mockImplementation(answer);
    gate();
    await flush();
    expect(host.innerHTML).toBe("");
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("makes no payment-related call just by being shown", async () => {
    billingStatus.mockResolvedValue({ enabled: true, subscribed: false });
    gate();
    await flush();
    expect(checkout).not.toHaveBeenCalled();
    expect(portal).not.toHaveBeenCalled();
  });
});
