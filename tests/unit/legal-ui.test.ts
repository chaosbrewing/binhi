// @vitest-environment jsdom
/**
 * The client side of Task 7: the sign-up terms box, the accept-now page, the legal footer, the legal page text and the
 * "Export my data" button. The server rules are covered by tests/integration/legal.test.ts; these check the screens.
 */
import { createElement, act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = {
  signup: vi.fn(),
  acceptTerms: vi.fn(),
  exportData: vi.fn(),
  legalText: vi.fn(),
  authProviders: vi.fn(),
  startOAuth: vi.fn(),
  login: vi.fn(),
};
vi.mock("../../src/client/api.js", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (api as Record<string, unknown>)[k] ?? vi.fn() }),
  ApiError: class ApiError extends Error {
    constructor(public status: number, public code: string, message: string, public details?: unknown) {
      super(message);
    }
  },
}));

type AuthValue = Record<string, unknown>;
let auth: AuthValue = {};
vi.mock("../../src/client/auth/AuthContext.js", () => ({ useAuth: () => auth }));

import { ApiError } from "../../src/client/api.js";
import { SignUp } from "../../src/client/auth/AuthScreens.js";
import { AcceptTerms } from "../../src/client/legal/AcceptTerms.js";
import { LegalDocument, LegalPage } from "../../src/client/legal/LegalPage.js";
import { LegalFooter, LegalGate, LEGAL_ORDER, LEGAL_TITLES } from "../../src/client/legal/LegalFooter.js";
import { LEGAL_TEXTS } from "../../src/server/legal/index.js";
import { DataExportSection } from "../../src/client/dashboard/DataExportSection.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LEGAL = { termsVersion: "7", reportAddress: "reports@binhi.test", complaintsAddress: "https://binhi.test/complaints-form" };
const USER = { id: "u1", email: "a@b.test", displayName: "A" };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset();
  api.authProviders.mockResolvedValue({ providers: [] });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function Where() {
  const loc = useLocation();
  return createElement("p", { "data-testid": "where" }, loc.pathname);
}
let mounts = 0;
/** Renders `element` at `path` inside a fresh router (a new key, since MemoryRouter reads initialEntries only once) that also shows the current address. */
const renderAt = (path: string, element: ReactElement, routePath = path) =>
  act(() => root.render(createElement(MemoryRouter, { key: ++mounts, initialEntries: [path] },
    createElement(Routes, null, createElement(Route, { path: routePath, element }), createElement(Route, { path: "*", element: createElement(Where) })),
    createElement(Where))));
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const q = <T extends Element>(sel: string) => host.querySelector<T>(sel);
const byText = (tag: string, text: string) => [...host.querySelectorAll<HTMLElement>(tag)].find((e) => e.textContent?.trim() === text);
const where = () => [...host.querySelectorAll('[data-testid="where"]')].map((e) => e.textContent).pop();
const submit = (form: HTMLFormElement | null) => act(() => { form!.requestSubmit(); });
const click = (el: Element | null | undefined) => act(() => { (el as HTMLElement).click(); });

describe("sign-up terms box", () => {
  const base = { user: null, setUser: vi.fn(), setTermsRequired: vi.fn(), signupEnabled: true };

  it("is not shown while the legal pages are not published, and sign-up sends no terms version", async () => {
    auth = { ...base, legal: null };
    api.signup.mockResolvedValue({ user: USER, termsRequired: false });
    renderAt("/signup", createElement(SignUp));
    await flush();
    expect(q('input[type="checkbox"]')).toBeNull();
    expect(host.textContent).not.toMatch(/Terms of Service/);
    submit(q("form"));
    await flush();
    expect(api.signup).toHaveBeenCalledTimes(1);
    expect(api.signup.mock.calls[0]![3]).toBeUndefined();
  });

  it("when published, refuses to send without the tick, shows an alert and moves focus to the box", async () => {
    auth = { ...base, legal: LEGAL };
    renderAt("/signup", createElement(SignUp));
    await flush();
    const box = q<HTMLInputElement>('input[type="checkbox"]')!;
    expect(box.closest("label")?.textContent).toContain("I agree to the BINHI Terms of Service.");
    expect(box.getAttribute("aria-describedby")).toBe("signup-terms-links");
    const links = [...host.querySelectorAll<HTMLAnchorElement>("#signup-terms-links a")].map((a) => [a.getAttribute("href"), a.target]);
    expect(links).toEqual([["/terms", "_blank"], ["/privacy", "_blank"]]);
    submit(q("form"));
    await flush();
    expect(api.signup).not.toHaveBeenCalled();
    expect(q('[role="alert"]')?.textContent).toMatch(/Tick the box/);
    expect(document.activeElement).toBe(box);
    expect(box.getAttribute("aria-invalid")).toBe("true");
    // Ticking the box clears the message and the invalid state.
    click(box);
    expect(q('[role="alert"]')).toBeNull();
    expect(box.hasAttribute("aria-invalid")).toBe(false);
  });

  it("when ticked, sends the current terms version", async () => {
    const setTermsRequired = vi.fn();
    auth = { ...base, setTermsRequired, legal: LEGAL };
    api.signup.mockResolvedValue({ user: USER, termsRequired: false });
    renderAt("/signup", createElement(SignUp));
    await flush();
    click(q('input[type="checkbox"]'));
    submit(q("form"));
    await flush();
    expect(api.signup.mock.calls[0]![3]).toBe("7");
    expect(setTermsRequired).toHaveBeenCalledWith(false);
  });
});

describe("accept-now page", () => {
  const base = { user: USER, loading: false, legal: LEGAL, termsRequired: true, logout: vi.fn() };

  it("keeps the person here until they tick the box, then records the version and returns them", async () => {
    const setTermsRequired = vi.fn();
    auth = { ...base, setTermsRequired };
    api.acceptTerms.mockResolvedValue({ ok: true, termsRequired: false });
    act(() => root.render(createElement(MemoryRouter, { initialEntries: [{ pathname: "/terms/accept", state: { from: "/ai" } }] },
      createElement(Routes, null, createElement(Route, { path: "/terms/accept", element: createElement(AcceptTerms) }), createElement(Route, { path: "*", element: createElement(Where) })))));
    await flush();
    expect(q("h1")?.textContent).toBe("Accept the terms to continue");
    expect(document.activeElement).toBe(q("h1"));
    expect(q<HTMLAnchorElement>('a[href="/account"]')).not.toBeNull();
    submit(q("form"));
    await flush();
    expect(api.acceptTerms).not.toHaveBeenCalled();
    expect(q('[role="alert"]')?.textContent).toMatch(/Tick the box/);
    click(q('input[type="checkbox"]'));
    expect(q('[role="alert"]')).toBeNull();
    submit(q("form"));
    await flush();
    expect(api.acceptTerms).toHaveBeenCalledWith("7");
    expect(setTermsRequired).toHaveBeenCalledWith(false);
    expect(where()).toBe("/ai");
  });

  it("moves focus to the heading once loading has finished, not only on the first render (Task 7 fix 1)", async () => {
    // The same tree (same key) rendered twice, so AcceptTerms stays mounted and only the auth answer changes.
    const tree = () => createElement(MemoryRouter, { key: "same", initialEntries: ["/terms/accept"] }, createElement(Routes, null, createElement(Route, { path: "/terms/accept", element: createElement(AcceptTerms) })));
    auth = { ...base, loading: true, setTermsRequired: vi.fn() };
    act(() => root.render(tree()));
    await flush();
    expect(q("h1")).toBeNull();
    auth = { ...base, loading: false, setTermsRequired: vi.fn() };
    act(() => root.render(tree()));
    await flush();
    expect(document.activeElement).toBe(q("h1"));
  });

  it("shows the server's message in an alert when saving fails, and stays on the page", async () => {
    auth = { ...base, setTermsRequired: vi.fn() };
    api.acceptTerms.mockRejectedValue(new ApiError(400, "TERMS_VERSION_MISMATCH", "The terms have changed. Reload the page."));
    renderAt("/terms/accept", createElement(AcceptTerms));
    await flush();
    click(q('input[type="checkbox"]'));
    submit(q("form"));
    await flush();
    expect(q('[role="alert"]')?.textContent).toBe("The terms have changed. Reload the page.");
    expect(q("h1")?.textContent).toBe("Accept the terms to continue");
  });

  it("sends the person on when nothing needs accepting or the legal pages are not published", async () => {
    auth = { ...base, termsRequired: false, setTermsRequired: vi.fn() };
    renderAt("/terms/accept", createElement(AcceptTerms));
    await flush();
    expect(where()).toBe("/");
    auth = { ...base, legal: null, setTermsRequired: vi.fn() };
    renderAt("/terms/accept", createElement(AcceptTerms));
    await flush();
    expect(where()).toBe("/");
  });
});

describe("legal footer", () => {
  it("is absent while the legal pages are not published", () => {
    auth = { legal: null };
    renderAt("/", createElement(LegalFooter), "/");
    expect(q("footer")).toBeNull();
  });

  it("lists the five pages in a labelled navigation region when published", () => {
    auth = { legal: LEGAL };
    renderAt("/", createElement(LegalFooter), "/");
    expect(q("nav")?.getAttribute("aria-label")).toBe("Legal");
    expect([...host.querySelectorAll("footer a")].map((a) => a.getAttribute("href"))).toEqual(LEGAL_ORDER.map((s) => `/${s}`));
    // The footer keeps its own copy of the titles so the texts can load later; it must match the texts.
    expect([...host.querySelectorAll("footer a")].map((a) => a.textContent)).toEqual(LEGAL_ORDER.map((s) => LEGAL_TEXTS.get(s)!.title));
    expect(LEGAL_ORDER.map((s) => LEGAL_TITLES[s])).toEqual(LEGAL_ORDER.map((s) => LEGAL_TEXTS.get(s)!.title));
  });

  it("stays out of the full-screen editors", () => {
    auth = { legal: LEGAL };
    for (const path of ["/studio/photo", "/studio/compress", "/studio/design/p1", "/sites/s1/edit"]) {
      renderAt(path, createElement(LegalFooter), path);
      expect(where(), "the router is really at this address").toBe(path);
      expect(q("footer"), path).toBeNull();
    }
    // The same footer does appear on an ordinary studio page, so the check above is not empty.
    renderAt("/projects", createElement(LegalFooter), "/projects");
    expect(q("footer")).not.toBeNull();
  });
});

describe("legal page loading (Task 7 fix 1)", () => {
  it("the gate sends the person home and asks for nothing while the legal pages are not published", async () => {
    auth = { loading: false, legal: null };
    renderAt("/terms", createElement(LegalGate, null, createElement(LegalPage, { slug: "terms" })));
    await flush();
    expect(where()).toBe("/");
    expect(api.legalText).not.toHaveBeenCalled();
    expect(q(".legal-doc")).toBeNull();
  });

  it("the gate does not render its child at all while unpublished, so the lazy page code is never requested", async () => {
    let rendered = 0;
    const Probe = () => { rendered++; return createElement("p", null, "probe"); };
    auth = { loading: false, legal: null };
    renderAt("/terms", createElement(LegalGate, null, createElement(Probe)));
    await flush();
    expect(rendered).toBe(0);
    auth = { loading: false, legal: LEGAL };
    renderAt("/terms", createElement(LegalGate, null, createElement(Probe)));
    await flush();
    expect(rendered).toBeGreaterThan(0);
  });

  it("asks the server for the text while published and shows it", async () => {
    auth = { loading: false, legal: LEGAL };
    api.legalText.mockResolvedValue({ slug: "terms", title: "Terms", markdown: "# Server heading\n\nWrite to [REPORT ADDRESS]." });
    renderAt("/terms", createElement(LegalGate, null, createElement(LegalPage, { slug: "terms" })));
    await flush();
    expect(api.legalText).toHaveBeenCalledWith("terms");
    expect(q("h1")?.textContent).toBe("Server heading");
    expect(q<HTMLAnchorElement>("a[href='mailto:reports@binhi.test']")).not.toBeNull();
  });

  it("shows an alert with a retry when the text cannot be loaded", async () => {
    auth = { loading: false, legal: LEGAL };
    api.legalText.mockRejectedValueOnce(new ApiError(404, "NOT_FOUND", "Page not found"));
    renderAt("/terms", createElement(LegalPage, { slug: "terms" }));
    await flush();
    expect(q("[role='alert']")?.textContent).toBe("Page not found");
    api.legalText.mockResolvedValue({ slug: "terms", title: "Terms", markdown: "# Again" });
    click(byText("button", "Try again"));
    await flush();
    expect(q("h1")?.textContent).toBe("Again");
  });
});

describe("legal page switching (Codex review, PR 19)", () => {
  // main.tsx reuses one LegalPage for every slug, so the component stays mounted while the slug prop changes.
  const renderSlug = (slug: "terms" | "privacy") =>
    act(() => root.render(createElement(MemoryRouter, { key: "same", initialEntries: ["/legal"] },
      createElement(Routes, null, createElement(Route, { path: "/legal", element: createElement(LegalPage, { slug }) })))));
  const deferred = <T,>() => {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  };

  it("a slow reply for the previous page does not replace the page the person moved to", async () => {
    auth = { loading: false, legal: LEGAL };
    const terms = deferred<unknown>();
    api.legalText.mockImplementation((slug: string) =>
      slug === "terms" ? terms.promise : Promise.resolve({ slug: "privacy", title: "Privacy", markdown: "# Privacy text" }));
    renderSlug("terms");
    await flush();
    renderSlug("privacy");
    await flush();
    expect(q("h1")?.textContent).toBe("Privacy text");
    terms.resolve({ slug: "terms", title: "Terms", markdown: "# Terms text" });
    await flush();
    expect(q("h1")?.textContent).toBe("Privacy text");
  });

  it("a late failure for the previous page does not show an alert over the page the person moved to", async () => {
    auth = { loading: false, legal: LEGAL };
    const terms = deferred<unknown>();
    api.legalText.mockImplementation((slug: string) =>
      slug === "terms" ? terms.promise : Promise.resolve({ slug: "privacy", title: "Privacy", markdown: "# Privacy text" }));
    renderSlug("terms");
    await flush();
    renderSlug("privacy");
    await flush();
    terms.reject(new ApiError(500, "INTERNAL", "Server broke"));
    await flush();
    expect(q("[role='alert']")).toBeNull();
    expect(q("h1")?.textContent).toBe("Privacy text");
  });
});

describe("legal page text", () => {
  const text = { slug: "x", title: "X", source: "test", markdown: "# Title\n\nRun by [COMPANY LEGAL NAME]. Write to [REPORT ADDRESS] or [COMPLAINTS ADDRESS].\n\n| A | B |\n|---|---|\n| 1 | 2 |\n" };

  it("fills in only the two configured addresses and keeps every other placeholder as written", () => {
    act(() => root.render(createElement(LegalDocument, { text, addresses: { reportAddress: LEGAL.reportAddress, complaintsAddress: LEGAL.complaintsAddress } })));
    expect(host.textContent).toContain("[COMPANY LEGAL NAME]");
    expect(q<HTMLAnchorElement>('a[href="mailto:reports@binhi.test"]')?.textContent).toBe("reports@binhi.test");
    expect(q<HTMLAnchorElement>('a[href="https://binhi.test/complaints-form"]')).not.toBeNull();
    expect(host.textContent).not.toContain("[REPORT ADDRESS]");
  });

  it("puts a table in a focusable, labelled region with column headers", () => {
    act(() => root.render(createElement(LegalDocument, { text, addresses: { reportAddress: null, complaintsAddress: null } })));
    const region = q<HTMLElement>('[role="region"]')!;
    expect(region.tabIndex).toBe(0);
    expect(region.getAttribute("aria-label")).toBe("Table: A, B");
    expect([...host.querySelectorAll("th")].map((th) => th.getAttribute("scope"))).toEqual(["col", "col"]);
    expect(host.textContent).toContain("[not set]");
  });
});

describe("Export my data", () => {
  it("downloads the file and says so in a status message", async () => {
    const blob = new Blob(["{}"], { type: "application/json" });
    api.exportData.mockResolvedValue({ blob, filename: "binhi-export-2026-12-07.json" });
    const created = vi.fn(() => "blob:test");
    const revoked = vi.fn();
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: revoked });
    const clicks: string[] = [];
    const spy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { clicks.push(this.download); });
    act(() => root.render(createElement(DataExportSection)));
    click(byText("button", "Export my data"));
    await flush();
    expect(created).toHaveBeenCalledWith(blob);
    expect(clicks).toEqual(["binhi-export-2026-12-07.json"]);
    expect(q('[role="status"]')?.textContent).toContain("binhi-export-2026-12-07.json");
    expect(host.textContent).toMatch(/Media files are listed/);
    spy.mockRestore();
  });

  it("shows an alert when the download fails", async () => {
    api.exportData.mockRejectedValue(new ApiError(429, "RATE_LIMITED", "Too many exports. Try again later."));
    act(() => root.render(createElement(DataExportSection)));
    click(byText("button", "Export my data"));
    await flush();
    expect(q('[role="alert"]')?.textContent).toBe("Too many exports. Try again later.");
    expect(q('[role="status"]')?.textContent).toBe("");
  });
});
