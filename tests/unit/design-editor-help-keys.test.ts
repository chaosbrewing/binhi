// @vitest-environment jsdom
/**
 * Final review finding 1: the Help menu sits in the studio top bar, and the design editor listens for arrow keys,
 * Delete and Backspace on the window to nudge or delete the selected layer. Keys pressed while the Help menu is
 * open belong to the menu: they must never move or delete the layer behind it (autosave would keep the change).
 *
 * Renders the real DesignEditor inside the real StudioShell (which holds the real HelpMenu) with the real
 * tutorial controller, in jsdom. Only the network, the sign-in state, the AI status and the toast are stubbed.
 */
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDesignDocument, makeLayer, type DesignDocument } from "../../src/core/creative/index.js";

const doc: DesignDocument = (() => {
  const d = createDesignDocument(800, 600);
  return { ...d, layers: [makeLayer("rect", d, { x: 100, y: 120, name: "Box" })] };
})();

const updateProject = vi.fn();
const api = {
  project: vi.fn(async () => ({ project: { id: "prj_1", name: "Card", kind: "design", revision: 1, document: doc } })),
  brandKits: vi.fn(async () => ({ kits: [] })),
  library: vi.fn(async () => ({ assets: [] })),
  updateProject,
};
vi.mock("../../src/client/api.js", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (api as Record<string, unknown>)[k] ?? vi.fn(async () => ({})) }),
  ApiError: class ApiError extends Error {},
}));
const USER = { id: "usr_help_keys", email: "a@example.com", displayName: "A" };
vi.mock("../../src/client/auth/AuthContext.js", () => ({ useAuth: () => ({ user: USER, logout: vi.fn(async () => undefined) }) }));
vi.mock("../../src/client/ai/aiClient.js", () => ({ useAiStatus: () => ({ status: { enabled: false, plan: "legacy", used: 0, limit: 0 }, refresh: () => undefined }) }));
vi.mock("../../src/client/components/Toast.js", () => ({ useToast: () => vi.fn() }));

import { DesignEditor } from "../../src/client/studio/design/DesignEditor.js";
import { onboarding } from "../../src/client/onboarding/controller.js";

let host: HTMLDivElement;
let root: Root;
const flush = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
const LAYER_ID = doc.layers[0]!.id;
const layerEl = () => host.querySelector<HTMLElement>(`[data-layer-id="${LAYER_ID}"]`);
const press = (target: Element, key: string) => act(() => { target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has no ResizeObserver; the editor uses one only to fit the artboard.
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
});
afterAll(() => onboarding.attachUser(null));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  localStorage.clear();
  onboarding.attachUser(USER.id);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(createElement(MemoryRouter, { initialEntries: ["/studio/design/prj_1"] }, createElement(Routes, null, createElement(Route, { path: "/studio/design/:projectId", element: createElement(DesignEditor) }))));
  });
  await flush();
  // Select the layer the way a keyboard user does: focus it and press Enter.
  const el = layerEl()!;
  el.focus();
  await press(el, "Enter");
  expect(layerEl()!.className).toContain("selected");
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.clearAllMocks();
});

async function openHelp(): Promise<HTMLElement> {
  const button = document.getElementById("onb-help-button");
  expect(button, "the Help button is in the studio top bar").not.toBeNull();
  await act(() => { button!.click(); });
  await flush();
  const popover = document.querySelector<HTMLElement>(".onb-popover");
  expect(popover, "the Help popover opened").not.toBeNull();
  return popover!;
}

describe("design editor keys while the Help menu is open (final review finding 1)", () => {
  it("control: with the menu closed, ArrowDown on the page nudges the selected layer (so the checks below can fail)", async () => {
    await press(document.body, "ArrowDown");
    expect(layerEl()!.style.top).toBe("121px");
  });

  it.each(["ArrowDown", "ArrowUp"])("%s inside the menu moves menu focus and leaves the layer where it was", async (key) => {
    const popover = await openHelp();
    const before = { left: layerEl()!.style.left, top: layerEl()!.style.top };
    await press(document.activeElement!, key);
    await press(document.activeElement!, key);
    expect(popover.contains(document.activeElement)).toBe(true);
    expect({ left: layerEl()!.style.left, top: layerEl()!.style.top }).toEqual(before);
    expect(before).toEqual({ left: "100px", top: "120px" });
    // Nothing changed, so autosave has nothing to send.
    await act(() => { vi.advanceTimersByTime(2000); });
    expect(updateProject).not.toHaveBeenCalled();
  });

  it("the menu keeps its own arrow keys from page listeners behind it", async () => {
    const popover = await openHelp();
    const seen: string[] = [];
    const listener = (e: KeyboardEvent) => seen.push(e.key);
    window.addEventListener("keydown", listener);
    try {
      const item = popover.querySelector<HTMLElement>("button")!;
      item.focus();
      await press(item, "ArrowDown");
      await press(document.activeElement!, "ArrowUp");
    } finally {
      window.removeEventListener("keydown", listener);
    }
    expect(seen).toEqual([]);
  });

  it("a key another control has already handled (default prevented) does not nudge the layer", async () => {
    const claim = (e: KeyboardEvent) => e.preventDefault();
    document.addEventListener("keydown", claim, true);
    try {
      await press(document.body, "ArrowDown");
    } finally {
      document.removeEventListener("keydown", claim, true);
    }
    expect(layerEl()!.style.top).toBe("120px");
  });

  const keys = ["Backspace", "Delete", "ArrowLeft", "ArrowRight"].flatMap((key) => [[key, "a menu item"], [key, "the open Help button"]] as const);
  it.each(keys)("%s on %s does not delete or move the layer", async (key, where) => {
    const popover = await openHelp();
    const target = where === "a menu item" ? popover.querySelector<HTMLElement>("button")! : document.getElementById("onb-help-button")!;
    target.focus();
    await press(target, key);
    expect(layerEl(), "the layer still exists").not.toBeNull();
    expect({ left: layerEl()!.style.left, top: layerEl()!.style.top }).toEqual({ left: "100px", top: "120px" });
    await act(() => { vi.advanceTimersByTime(2000); });
    expect(updateProject).not.toHaveBeenCalled();
  });
});

describe("design editor keys inside the tutorial step card or completion dialog (Codex review, PR 19)", () => {
  // The tutorial card (StepLayer: .onb-card, role="dialog" aria-modal="false") and the completion dialog
  // (Panels: .onb-dialog, role="dialog") only intercept Escape and Tab. A stand-in with the same class and
  // role is mounted beside the editor so the window listener sees a key whose target sits inside it.
  const surfaces = [
    ["the tutorial step card", '<div class="onb-card onb-shell" role="dialog" aria-modal="false"><button type="button">Next</button></div>'],
    ["the completion dialog", '<div class="onb-dialog onb-shell" role="dialog" aria-modal="true"><button type="button">Done</button></div>'],
  ] as const;
  const cases = ["Backspace", "Delete", "ArrowLeft", "ArrowDown"].flatMap((key) => surfaces.map(([name, html]) => [key, name, html] as const));
  it.each(cases)("%s pressed in %s does not delete or move the selected layer", async (key, _name, html) => {
    const wrap = document.createElement("div");
    wrap.innerHTML = html;
    document.body.appendChild(wrap);
    const button = wrap.querySelector<HTMLElement>("button")!;
    button.focus();
    await press(button, key);
    expect(layerEl(), "the layer still exists").not.toBeNull();
    expect({ left: layerEl()!.style.left, top: layerEl()!.style.top }).toEqual({ left: "100px", top: "120px" });
    await act(() => { vi.advanceTimersByTime(2000); });
    expect(updateProject).not.toHaveBeenCalled();
  });
});
