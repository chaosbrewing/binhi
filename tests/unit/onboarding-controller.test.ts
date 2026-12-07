import { afterEach, describe, expect, it, vi } from "vitest";
import { OnboardingController } from "../../src/client/onboarding/controller.js";
import { DISABLE_KEY, OnboardingStorage, stateKey } from "../../src/client/onboarding/storage.js";
import { choosePlacement, overlapArea } from "../../src/client/onboarding/targets.js";

function setup(seed?: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(seed ?? {}));
  const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
  const c = new OnboardingController(new OnboardingStorage(() => store));
  return { c, map };
}
const stored = (map: Map<string, string>, user = "u1") => JSON.parse(map.get(stateKey(user)) ?? "null");

afterEach(() => vi.restoreAllMocks());

describe("controller", () => {
  it("is not enabled without a profile, and shows Welcome (NOT_STARTED) for a new one", () => {
    const { c } = setup();
    expect(c.getSnapshot().enabled).toBe(false);
    c.attachUser("u1");
    const s = c.getSnapshot();
    expect(s.enabled).toBe(true);
    expect(s.state.status).toBe("NOT_STARTED");
    expect(s.paused).toBe(false);
    c.attachUser(null);
    expect(c.getSnapshot().enabled).toBe(false);
  });

  it("the kill switch keeps the tutorial off", () => {
    const { c } = setup({ [DISABLE_KEY]: "1" });
    c.attachUser("u1");
    expect(c.getSnapshot().enabled).toBe(false);
  });

  it("Start moves to step 1 unpaused, asks for focus, and persists", () => {
    const { c, map } = setup();
    c.attachUser("u1");
    c.start();
    const s = c.getSnapshot();
    expect(s.state).toMatchObject({ status: "IN_PROGRESS", step: 1 });
    expect(s.paused).toBe(false);
    expect(s.focusCardRequest).toBe(1);
    expect(stored(map).status).toBe("IN_PROGRESS");
  });

  it("Skip for Now is one action and persists, so a relaunch shows no Welcome", () => {
    const { c, map } = setup();
    c.attachUser("u1");
    c.skipTutorial();
    expect(c.getSnapshot().state.status).toBe("SKIPPED");
    const again = new OnboardingController(new OnboardingStorage(() => ({ getItem: (k: string) => map.get(k) ?? null, setItem: () => undefined, removeItem: () => undefined })));
    again.attachUser("u1");
    expect(again.getSnapshot().state.status).toBe("SKIPPED");
  });

  it("Exit pauses and keeps the step; Resume brings the card back and asks for focus", () => {
    const { c } = setup();
    c.attachUser("u1");
    c.start();
    c.verify(1);
    c.next();
    c.exit();
    expect(c.getSnapshot()).toMatchObject({ paused: true });
    expect(c.getSnapshot().state).toMatchObject({ status: "IN_PROGRESS", step: 2 });
    const before = c.getSnapshot().focusCardRequest;
    c.resume();
    expect(c.getSnapshot().paused).toBe(false);
    expect(c.getSnapshot().focusCardRequest).toBe(before + 1);
  });

  it("a relaunch in the middle offers Resume once and shows no card until chosen", () => {
    const first = setup();
    first.c.attachUser("u1");
    first.c.start();
    first.c.verify(1);
    first.c.next();
    first.c.verify(2, "p1");
    first.c.next();
    const second = setup(Object.fromEntries(first.map));
    second.c.attachUser("u1");
    const s = second.c.getSnapshot();
    expect(s.state).toMatchObject({ status: "IN_PROGRESS", step: 3, projectId: "p1" });
    expect(s.paused).toBe(true);
    expect(s.resumePromptPending).toBe(true);
    second.c.dismissResumePrompt();
    expect(second.c.getSnapshot().resumePromptPending).toBe(false);
    expect(second.c.getSnapshot().state.step).toBe(3);
  });

  it("Restart and Replay go to step 1 without touching the stored project of another profile", () => {
    const { c, map } = setup();
    c.attachUser("u1");
    c.start();
    c.verify(1);
    c.next();
    c.verify(2, "p1");
    c.next();
    c.restart();
    expect(c.getSnapshot().state).toMatchObject({ status: "IN_PROGRESS", step: 1, projectId: null, verified: [] });
    expect(map.has(stateKey("u2"))).toBe(false);
  });

  it("next is refused until the step is verified; advance verifies then moves on", () => {
    const { c } = setup();
    c.attachUser("u1");
    c.start();
    c.next();
    expect(c.getSnapshot().state.step).toBe(1);
    c.advance();
    expect(c.getSnapshot().state).toMatchObject({ step: 2, verified: [1] });
  });

  it("verify with dwell marks the step until next or back clears it", () => {
    const { c } = setup();
    c.attachUser("u1");
    c.start();
    c.verify(1, undefined, true);
    expect(c.getSnapshot().dwellStep).toBe(1);
    c.next();
    expect(c.getSnapshot().dwellStep).toBeNull();
    expect(c.getSnapshot().state.step).toBe(2);
    c.verify(2, "p", true);
    c.back();
    expect(c.getSnapshot().dwellStep).toBeNull();
  });

  it("verifying step 7 completes and opens the completion panel exactly once; it is not reopened on relaunch", () => {
    const { c, map } = setup();
    c.attachUser("u1");
    c.start();
    for (let step = 1; step < 7; step++) {
      c.verify(step, step === 2 ? "p1" : undefined);
      c.next();
    }
    expect(c.getSnapshot().completionOpen).toBe(false);
    c.verify(7);
    expect(c.getSnapshot().state.status).toBe("COMPLETED");
    expect(c.getSnapshot().completionOpen).toBe(true);
    c.closeCompletion();
    expect(c.getSnapshot().completionOpen).toBe(false);
    const again = setup(Object.fromEntries(map));
    again.c.attachUser("u1");
    expect(again.c.getSnapshot().state.status).toBe("COMPLETED");
    expect(again.c.getSnapshot().completionOpen).toBe(false);
  });

  it("an error hides the tutorial for the session, warns once, and stored progress is untouched", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { c, map } = setup();
    c.attachUser("u1");
    c.start();
    const before = map.get(stateKey("u1"));
    c.fail(new Error("boom"));
    c.fail(new Error("again"));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(c.getSnapshot()).toMatchObject({ broken: true, enabled: false });
    expect(map.get(stateKey("u1"))).toBe(before);
    c.attachUser("u1");
    expect(c.getSnapshot().enabled).toBe(false);
  });

  it("the reduce-transparency preference persists", () => {
    const { c, map } = setup();
    c.setReduceTransparency(true);
    expect(c.getSnapshot().prefs.reduceTransparency).toBe(true);
    expect(JSON.parse(map.get("binhi.onboarding.prefs")!)).toEqual({ reduceTransparency: true });
  });

  it("announce changes liveId so the same words are announced again", () => {
    const { c } = setup();
    c.announce("Step 1 of 7: Your workspace");
    const a = c.getSnapshot().liveId;
    c.announce("Step 1 of 7: Your workspace");
    expect(c.getSnapshot().liveId).toBe(a + 1);
  });
});

describe("card placement", () => {
  const viewport = { width: 1280, height: 800 };
  const card = { width: 340, height: 300 };

  it("prefers the side of the target with free space and stays inside the window", () => {
    const target = { left: 20, top: 100, width: 220, height: 400 };
    const p = choosePlacement(card, viewport, target, []);
    expect(p.left).toBe(target.left + target.width + 16);
    const edge = choosePlacement(card, viewport, { left: 1100, top: 700, width: 160, height: 80 }, []);
    expect(edge.left).toBeGreaterThanOrEqual(16);
    expect(edge.left + card.width).toBeLessThanOrEqual(viewport.width - 16);
    expect(edge.top + card.height).toBeLessThanOrEqual(viewport.height - 16);
  });

  it("never covers the target when there is room", () => {
    const target = { left: 300, top: 60, width: 500, height: 44 };
    const p = choosePlacement(card, viewport, target, []);
    expect(overlapArea({ ...p, ...card }, target)).toBe(0);
  });

  it("keeps off the artboard and off the focused element when it can", () => {
    const target = { left: 20, top: 100, width: 220, height: 400 };
    const artboard = { left: 300, top: 120, width: 560, height: 560 };
    const p = choosePlacement(card, viewport, target, [artboard]);
    expect(overlapArea({ ...p, ...card }, artboard)).toBe(0);
    const focused = { left: 1000, top: 60, width: 200, height: 40 };
    const q = choosePlacement(card, viewport, null, [focused]);
    expect(overlapArea({ ...q, ...card }, focused)).toBe(0);
  });

  it("falls back to a corner when there is no target", () => {
    const p = choosePlacement(card, viewport, null, []);
    expect(p).toEqual({ left: viewport.width - card.width - 16, top: viewport.height - card.height - 16 });
  });

  it("overlapArea is zero for disjoint boxes", () => {
    expect(overlapArea({ left: 0, top: 0, width: 10, height: 10 }, { left: 20, top: 20, width: 5, height: 5 })).toBe(0);
    expect(overlapArea({ left: 0, top: 0, width: 10, height: 10 }, { left: 5, top: 5, width: 10, height: 10 })).toBe(25);
  });
});
