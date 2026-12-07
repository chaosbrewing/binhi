import { describe, expect, it } from "vitest";
import { DISABLE_KEY, OnboardingStorage, PREFS_KEY, stateKey } from "../../src/client/onboarding/storage.js";
import { initialState, reduce } from "../../src/client/onboarding/state.js";

function memoryStore() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

const throwing = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("quota");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};

describe("onboarding storage", () => {
  it("round-trips the state under a per-profile key", () => {
    const store = memoryStore();
    const s = new OnboardingStorage(() => store);
    const state = reduce(initialState(), { type: "start" });
    s.saveState("user-1", state);
    expect(store.map.has("binhi.onboarding.v1:user-1")).toBe(true);
    expect(s.loadState("user-1")).toEqual(state);
    expect(s.loadState("user-2").status).toBe("NOT_STARTED");
  });

  it("stores only the documented fields and nothing about project content", () => {
    const store = memoryStore();
    const s = new OnboardingStorage(() => store);
    s.saveState("u", reduce(reduce(initialState(), { type: "start" }), { type: "verify", step: 1 }));
    expect([...store.map.keys()]).toEqual([stateKey("u")]);
    const stored = JSON.parse(store.map.get(stateKey("u"))!);
    expect(Object.keys(stored).sort()).toEqual(["projectId", "skipped", "status", "step", "updatedAt", "v", "verified"]);
  });

  it("treats corrupt or foreign values as NOT_STARTED", () => {
    const store = memoryStore();
    const s = new OnboardingStorage(() => store);
    for (const raw of ["{not json", "null", "[]", '{"v":1}', '{"v":1,"status":"IN_PROGRESS","step":99,"projectId":null,"verified":[],"skipped":[],"updatedAt":"x"}', "42"]) {
      store.map.set(stateKey("u"), raw);
      expect(s.loadState("u").status).toBe("NOT_STARTED");
    }
  });

  it("keeps working in memory when storage throws on every call", () => {
    const s = new OnboardingStorage(() => throwing);
    expect(s.loadState("u").status).toBe("NOT_STARTED");
    expect(s.isDisabled()).toBe(false);
    const state = reduce(initialState(), { type: "start" });
    expect(() => s.saveState("u", state)).not.toThrow();
    expect(s.loadState("u")).toEqual(state);
  });

  it("falls back to memory when there is no storage at all", () => {
    const s = new OnboardingStorage(() => null);
    const state = reduce(initialState(), { type: "start" });
    s.saveState("u", state);
    expect(s.loadState("u")).toEqual(state);
  });

  it("honours the kill switch", () => {
    const store = memoryStore();
    const s = new OnboardingStorage(() => store);
    expect(s.isDisabled()).toBe(false);
    store.map.set(DISABLE_KEY, "1");
    expect(s.isDisabled()).toBe(true);
    store.map.set(DISABLE_KEY, "0");
    expect(s.isDisabled()).toBe(false);
  });

  it("stores the reduce-transparency preference and ignores garbage", () => {
    const store = memoryStore();
    const s = new OnboardingStorage(() => store);
    expect(s.loadPrefs()).toEqual({ reduceTransparency: false });
    s.savePrefs({ reduceTransparency: true });
    expect(s.loadPrefs()).toEqual({ reduceTransparency: true });
    store.map.set(PREFS_KEY, '{"reduceTransparency":"yes"}');
    expect(s.loadPrefs()).toEqual({ reduceTransparency: false });
    store.map.set(PREFS_KEY, "garbage");
    expect(s.loadPrefs()).toEqual({ reduceTransparency: false });
  });
  it("after a failed write (storage full), reads return the newer in-memory value, not the stale stored one, until a write succeeds", () => {
    const store = memoryStore();
    let full = false;
    const backing = {
      getItem: store.getItem,
      removeItem: store.removeItem,
      setItem: (k: string, v: string) => {
        if (full) throw new Error("QuotaExceededError");
        store.setItem(k, v);
      },
    };
    const s = new OnboardingStorage(() => backing);
    const started = reduce(initialState(), { type: "start" });
    s.saveState("user-1", started);
    full = true;
    const skipped = reduce(started, { type: "skipTutorial" });
    s.saveState("user-1", skipped);
    expect(store.map.get(stateKey("user-1"))).toBe(JSON.stringify(started));
    expect(s.loadState("user-1")).toEqual(skipped);
    full = false;
    s.saveState("user-1", skipped);
    expect(store.map.get(stateKey("user-1"))).toBe(JSON.stringify(skipped));
    store.map.set(stateKey("user-1"), JSON.stringify(started));
    expect(s.loadState("user-1")).toEqual(started);
  });
});
