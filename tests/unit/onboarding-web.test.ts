import { describe, expect, it } from "vitest";
import { OnboardingController } from "../../src/client/onboarding/controller.js";
import { isStudioRoute } from "../../src/client/onboarding/routes.js";
import { OnboardingStorage, stateKey } from "../../src/client/onboarding/storage.js";

function setup() {
  const map = new Map<string, string>();
  const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
  return { c: new OnboardingController(new OnboardingStorage(() => store)), map };
}

describe("web tutorial: where it runs", () => {
  it("runs on the studio routes", () => {
    for (const p of ["/", "/projects", "/projects/", "/recent", "/library", "/templates", "/brand-kits", "/account", "/studio/design", "/studio/design/abc-123", "/studio/photo", "/studio/photo/abc", "/studio/compress", "/studio/convert", "/studio/forms", "/studio/pdf"]) {
      expect(isStudioRoute(p), p).toBe(true);
    }
  });
  it("does not run on the sign-in screens, the Website Builder, or anything unknown", () => {
    for (const p of ["/signin", "/signup", "/websites", "/sites/new", "/sites/s1/edit", "/api/health", "/studio", "/studio/other", "/projectsx", "/account/extra", "/s/some-published-page", ""]) {
      expect(isStudioRoute(p), p).toBe(false);
    }
  });
});

describe("web tutorial: one browser, several accounts", () => {
  it("a second account starts fresh, and the first account's progress is kept", () => {
    const { c, map } = setup();
    c.attachUser("user-a");
    c.start();
    c.verify(1);
    c.next();
    expect(c.getSnapshot().state).toMatchObject({ status: "IN_PROGRESS", step: 2 });
    c.attachUser("user-b");
    expect(c.getSnapshot().state).toMatchObject({ status: "NOT_STARTED", step: 1, verified: [], projectId: null });
    expect(c.getSnapshot().resumePromptPending).toBe(false);
    c.skipTutorial();
    expect(JSON.parse(map.get(stateKey("user-b"))!)).toMatchObject({ status: "SKIPPED" });
    expect(JSON.parse(map.get(stateKey("user-a"))!)).toMatchObject({ status: "IN_PROGRESS", step: 2, verified: [1] });
    c.attachUser("user-a");
    expect(c.getSnapshot().state).toMatchObject({ status: "IN_PROGRESS", step: 2 });
  });

  it("signing out clears what is in memory, writes nothing, and the next account does not inherit it", () => {
    const { c, map } = setup();
    c.attachUser("user-a");
    c.start();
    c.verify(1);
    const before = new Map(map);
    c.attachUser(null);
    expect(c.getSnapshot()).toMatchObject({ enabled: false, userId: null, paused: false, resumePromptPending: false, completionOpen: false });
    expect(c.getSnapshot().state.status).toBe("NOT_STARTED");
    expect(map).toEqual(before);
    // Nothing a signed-out page does can write progress under any account.
    expect(() => {
      c.verify(1);
      c.next();
      c.skipTutorial();
      c.restart();
    }).not.toThrow();
    expect(map).toEqual(before);
    c.attachUser("user-b");
    expect(c.getSnapshot().state).toMatchObject({ status: "NOT_STARTED", verified: [] });
    expect(map.has(stateKey("user-b"))).toBe(false);
  });

  it("an account is never read under another account's key", () => {
    const { c, map } = setup();
    map.set(stateKey("user-a"), JSON.stringify({ v: 1, status: "COMPLETED", step: 7, projectId: "p", verified: [1, 2, 3, 4, 5, 6, 7], skipped: [], updatedAt: "2026-12-07T00:00:00.000Z" }));
    c.attachUser("user-b");
    expect(c.getSnapshot().state.status).toBe("NOT_STARTED");
    c.attachUser("user-a");
    expect(c.getSnapshot().state.status).toBe("COMPLETED");
    expect(c.getSnapshot().completionOpen).toBe(false);
  });
});
