// @vitest-environment jsdom
/**
 * The account page shows "Plan and usage" only while plan limits are enforced (Task 8). With the shipped defaults
 * (every flag off) nobody sees a plan section. The server rules are covered by tests/integration/plans.test.ts and
 * tests/integration/health.test.ts; this checks that the page follows the answer the server gives.
 */
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLANS } from "../../src/core/plans.js";

const api = {
  authMethods: vi.fn(),
  plan: vi.fn(),
  billingStatus: vi.fn(),
};
vi.mock("../../src/client/api.js", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (api as Record<string, unknown>)[k] ?? vi.fn() }),
  ApiError: class ApiError extends Error {},
}));

let auth: Record<string, unknown> = {};
vi.mock("../../src/client/auth/AuthContext.js", () => ({ useAuth: () => auth }));

import { AccountPage } from "../../src/client/dashboard/AccountPage.js";

const USER = { id: "usr_1", email: "a@example.com", displayName: "A" };
let host: HTMLDivElement;
let root: Root;
const flush = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
const headings = () => [...host.querySelectorAll("h2")].map((h) => h.textContent);
async function show() {
  await act(async () => {
    root.render(createElement(MemoryRouter, { initialEntries: ["/account"] }, createElement(AccountPage)));
  });
  await flush();
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  api.authMethods.mockResolvedValue({ hasPassword: true, identities: [], providers: [], reauthenticated: false });
  api.plan.mockResolvedValue({ plan: "free", limits: PLANS.free, usage: { sites: 2, projects: 1 } });
  api.billingStatus.mockResolvedValue({ enabled: false, subscribed: false });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

describe("account page: Plan and usage follows plansEnforced", () => {
  it("is not shown when the server says enforcement is off, and the plan is not even requested", async () => {
    auth = { user: USER, setUser: vi.fn(), plansEnforced: false };
    await show();
    expect(headings()).not.toContain("Plan and usage");
    expect(host.textContent).not.toContain("Websites");
    expect(host.textContent).not.toContain("Plan names and limits are not final");
    expect(api.plan).not.toHaveBeenCalled();
  });

  it("is not shown when the answer has no plansEnforced at all (an older server), as with every flag off", async () => {
    auth = { user: USER, setUser: vi.fn() };
    await show();
    expect(headings()).not.toContain("Plan and usage");
    expect(api.plan).not.toHaveBeenCalled();
  });

  it("is shown when enforcement is on, with the numbers the server reports", async () => {
    auth = { user: USER, setUser: vi.fn(), plansEnforced: true };
    await show();
    expect(headings()).toContain("Plan and usage");
    expect(api.plan).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain("Free");
    expect(host.textContent).toContain("2 of 3");
  });

  it("leaves the other sections of the page as they are, on and off", async () => {
    for (const plansEnforced of [false, true]) {
      auth = { user: USER, setUser: vi.fn(), plansEnforced };
      await show();
      expect(headings()).toEqual(expect.arrayContaining(["Sign-in methods", "Delete account"]));
      act(() => root.unmount());
      root = createRoot(host);
    }
  });

  it("keeps the retry for a failed plan request when enforcement is on", async () => {
    auth = { user: USER, setUser: vi.fn(), plansEnforced: true };
    api.plan.mockRejectedValueOnce(new Error("down"));
    await show();
    expect(host.textContent).toContain("Could not load your plan and usage.");
    expect([...host.querySelectorAll("button")].some((b) => b.textContent === "Try again")).toBe(true);
  });
});
