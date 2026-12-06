import { describe, expect, it } from "vitest";
import { allVerified, describeStatus, initialState, parseState, reduce, TOTAL_STEPS, type OnboardingState } from "../../src/client/onboarding/state.js";

const T = "2026-11-14T10:00:00.000Z";
const started = (): OnboardingState => reduce(initialState(T), { type: "start" }, T);

/** Verify and advance through steps 1..n (as the engine does). */
function through(state: OnboardingState, n: number): OnboardingState {
  let s = state;
  for (let step = 1; step <= n; step++) {
    s = reduce(s, { type: "verify", step, projectId: step === 2 ? "p1" : undefined }, T);
    if (step < TOTAL_STEPS) s = reduce(s, { type: "next" }, T);
  }
  return s;
}

describe("onboarding state machine", () => {
  it("starts NOT_STARTED at step 1 with nothing verified", () => {
    expect(initialState(T)).toEqual({ v: 1, status: "NOT_STARTED", step: 1, projectId: null, verified: [], skipped: [], updatedAt: T });
  });

  it("start moves NOT_STARTED to IN_PROGRESS step 1, and is ignored from any other status", () => {
    const s = started();
    expect(s.status).toBe("IN_PROGRESS");
    expect(s.step).toBe(1);
    expect(reduce(s, { type: "start" }, T)).toBe(s);
    const skipped = reduce(initialState(T), { type: "skipTutorial" }, T);
    expect(reduce(skipped, { type: "start" }, T)).toBe(skipped);
  });

  it("skipTutorial ends NOT_STARTED or IN_PROGRESS as SKIPPED in one action, and is ignored afterwards", () => {
    expect(reduce(initialState(T), { type: "skipTutorial" }, T).status).toBe("SKIPPED");
    const mid = through(started(), 3);
    expect(reduce(mid, { type: "skipTutorial" }, T).status).toBe("SKIPPED");
    const done = reduce(initialState(T), { type: "skipTutorial" }, T);
    expect(reduce(done, { type: "skipTutorial" }, T)).toBe(done);
  });

  it("next is refused until the current step is verified: a click alone never advances", () => {
    const s = started();
    expect(reduce(s, { type: "next" }, T)).toBe(s);
    const v = reduce(s, { type: "verify", step: 1 }, T);
    expect(reduce(v, { type: "next" }, T).step).toBe(2);
  });

  it("verify only counts for the current step of an IN_PROGRESS tutorial", () => {
    const s = started();
    expect(reduce(s, { type: "verify", step: 3 }, T)).toBe(s);
    expect(reduce(initialState(T), { type: "verify", step: 1 }, T).verified).toEqual([]);
    const v = reduce(s, { type: "verify", step: 1 }, T);
    expect(v.verified).toEqual([1]);
    expect(reduce(v, { type: "verify", step: 1 }, T).verified).toEqual([1]);
  });

  it("verify of step 2 can record the project the tutorial created", () => {
    const s = through(started(), 2);
    expect(s.projectId).toBe("p1");
    expect(s.step).toBe(3);
  });

  it("back goes one step, never below 1, and does not undo verification", () => {
    const s = through(started(), 3);
    expect(s.step).toBe(4);
    const b = reduce(s, { type: "back" }, T);
    expect(b.step).toBe(3);
    expect(b.verified).toEqual([1, 2, 3]);
    expect(reduce(started(), { type: "back" }, T).step).toBe(1);
  });

  it("verifying every step ends in COMPLETED", () => {
    const s = through(started(), TOTAL_STEPS);
    expect(s.status).toBe("COMPLETED");
    expect(allVerified(s)).toBe(true);
  });

  it("a skipped step is never counted as verified, so a walk-through with a skip does not complete", () => {
    let s = through(started(), 3);
    s = reduce(s, { type: "skipStep" }, T);
    expect(s.skipped).toEqual([4]);
    expect(s.step).toBe(5);
    for (let step = 5; step <= TOTAL_STEPS; step++) {
      s = reduce(s, { type: "verify", step }, T);
      if (step < TOTAL_STEPS) s = reduce(s, { type: "next" }, T);
    }
    expect(s.status).toBe("SKIPPED");
    expect(allVerified(s)).toBe(false);
    expect(describeStatus(s)).toBe("Finished with skipped steps (6 of 7 done)");
  });

  it("skipping the last step finishes the tutorial as SKIPPED", () => {
    let s = through(started(), 6);
    s = reduce(s, { type: "skipStep" }, T);
    expect(s.status).toBe("SKIPPED");
  });

  it("restart returns to step 1 from every status and clears progress", () => {
    for (const s of [initialState(T), through(started(), 4), through(started(), TOTAL_STEPS), reduce(started(), { type: "skipTutorial" }, T)]) {
      const r = reduce(s, { type: "restart" }, T);
      expect(r).toMatchObject({ status: "IN_PROGRESS", step: 1, projectId: null, verified: [], skipped: [] });
    }
  });

  it("transitions never mutate their input", () => {
    const s = through(started(), 3);
    const copy = JSON.parse(JSON.stringify(s));
    reduce(s, { type: "back" }, T);
    reduce(s, { type: "skipStep" }, T);
    reduce(s, { type: "restart" }, T);
    expect(s).toEqual(copy);
  });

  it("describeStatus words", () => {
    expect(describeStatus(initialState(T))).toBe("Not started");
    expect(describeStatus(through(started(), 2))).toBe("Step 3 of 7");
    expect(describeStatus(through(started(), TOTAL_STEPS))).toBe("Completed");
    expect(describeStatus(reduce(started(), { type: "skipTutorial" }, T))).toBe("Skipped");
  });
});

describe("parseState (what is read back from storage)", () => {
  const good = () => JSON.parse(JSON.stringify(through(started(), 3)));

  it("accepts exactly the documented shape", () => {
    expect(parseState(good())).toEqual(good());
  });

  it("rejects wrong versions, extra or missing fields, and out-of-range values", () => {
    expect(parseState({ ...good(), v: 2 })).toBeNull();
    expect(parseState({ ...good(), extra: 1 })).toBeNull();
    const { updatedAt: _omit, ...missing } = good();
    expect(parseState(missing)).toBeNull();
    expect(parseState({ ...good(), step: 0 })).toBeNull();
    expect(parseState({ ...good(), step: 8 })).toBeNull();
    expect(parseState({ ...good(), step: 2.5 })).toBeNull();
    expect(parseState({ ...good(), status: "DONE" })).toBeNull();
    expect(parseState({ ...good(), verified: [1, 9] })).toBeNull();
    expect(parseState({ ...good(), verified: "1,2" })).toBeNull();
    expect(parseState({ ...good(), projectId: "" })).toBeNull();
    expect(parseState({ ...good(), projectId: 5 })).toBeNull();
    expect(parseState(null)).toBeNull();
    expect(parseState([])).toBeNull();
    expect(parseState("IN_PROGRESS")).toBeNull();
  });
});
