import { describe, expect, it } from "vitest";
import { createSignals, EMPTY_EDITOR, hashLayers, hashText, type EditorSnapshot, type SignalState } from "../../src/client/onboarding/signals.js";
import { editorRouteFor, evaluate, hintFor, inTutorialEditor, layerPropertyChanged, newBaseline, observe, routeForStep, STEPS, stepDefinition, type Baseline, type Context } from "../../src/client/onboarding/steps.js";
import { desktopStrings, strings, webStrings } from "../../src/client/onboarding/strings.js";
import { TOTAL_STEPS } from "../../src/client/onboarding/state.js";

const PID = "proj-1";
const editor = (over: Partial<EditorSnapshot> = {}): EditorSnapshot => ({ ...EMPTY_EDITOR, projectId: PID, loaded: true, saveState: "saved", ...over });
const sigState = (over: Partial<SignalState> = {}): SignalState => ({ editor: EMPTY_EDITOR, seq: 0, designCreated: null, createFailed: null, exportRendered: null, exportSaved: null, ...over });
const base = (over: Partial<Baseline> = {}): Baseline => ({ seq: 0, designId: PID, layerCount: 0, layerHashes: {}, saveSeen: false, leftEditor: false, ...over });
const ctx = (step: number, over: Partial<Context> = {}): Context => ({ step, route: `/studio/design/${PID}`, projectId: PID, signals: sigState({ editor: editor() }), baseline: base(), ...over });

/** The wording as comparable text: functions by their source (two copies of the same function are never `===`). */
const plain = (value: unknown) => JSON.stringify(value, (_k, v: unknown) => (typeof v === "function" ? v.toString() : v));

describe("step definitions", () => {
  it("are seven, in order, with copy from the one strings module", () => {
    expect(STEPS).toHaveLength(TOTAL_STEPS);
    expect(STEPS.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(STEPS.map((s) => s.title)).toEqual(["Your workspace", "Create a design", "Add something", "Make it yours", "BINHI saves for you", "Find your design again", "Export your design"]);
    expect(STEPS.filter((s) => s.informational).map((s) => s.n)).toEqual([1]);
    expect(stepDefinition(0).n).toBe(1);
    expect(stepDefinition(99).n).toBe(7);
  });

  it("on the web, no step's title, body or done text mentions a desktop-only feature (Backups, This computer, folder; case-insensitive)", () => {
    expect(webStrings.steps.map((s) => s.title)).toEqual(desktopStrings.steps.map((s) => s.title));
    for (const step of webStrings.steps) {
      for (const text of [step.title, step.body, step.done]) expect(text, `step "${step.title}"`).not.toMatch(/backups|this computer|folder/i);
    }
    // The hints that can follow the export step, and everything else the tutorial says.
    const hints = [webStrings.hints.exportCancelled, webStrings.hints.exportError("x"), webStrings.hints.exportError(null), webStrings.hints.exportWrongType];
    for (const text of [...hints, JSON.stringify(webStrings)]) expect(text).not.toMatch(/backups|this computer|folder/i);
    // The build under test (a browser, not the desktop window) uses the web wording.
    expect(plain(strings)).toBe(plain(webStrings));
  });

  it("the desktop wording is unchanged, and the two builds differ only in the export step and its two hints", () => {
    expect(desktopStrings.steps[6]).toEqual({ title: "Export your design", body: "Choose PNG, press Export design, then Export to folder… and pick a folder.", done: "your design is exported" });
    expect(desktopStrings.hints.exportCancelled).toBe("No file was saved. Try Export to folder… again when you're ready.");
    expect(webStrings.steps.slice(0, 6)).toEqual(desktopStrings.steps.slice(0, 6));
    for (const key of ["welcome", "completion", "card", "resume", "help", "notFound"] as const) expect(plain(webStrings[key]), key).toBe(plain(desktopStrings[key]));
    const { exportCancelled: _a, ...webHints } = webStrings.hints;
    const { exportCancelled: _b, ...desktopHints } = desktopStrings.hints;
    expect(plain(webHints)).toBe(plain(desktopHints));
    expect(webStrings.steps[6]!.body).not.toBe(desktopStrings.steps[6]!.body);
  });

  it("copy is plain words: no internal jargon", () => {
    const all = JSON.stringify(strings).toLowerCase();
    for (const word of ["revision", "layer id", "node", "json", "api", "localstorage", "telemetry"]) expect(all).not.toContain(word);
  });
});

describe("step 1 is informational", () => {
  it("never verifies on its own", () => {
    expect(evaluate(ctx(1))).toBe("pending");
  });
});

describe("step 2: a design the person created is open in the editor", () => {
  it("is pending with no created design, and when the editor shows a different design", () => {
    expect(evaluate(ctx(2, { signals: sigState({ editor: editor() }) }))).toBe("pending");
    expect(evaluate(ctx(2, { signals: sigState({ seq: 1, designCreated: { n: 1, projectId: "other" }, editor: editor() }) }))).toBe("pending");
  });
  it("is pending until the editor has loaded the design", () => {
    expect(evaluate(ctx(2, { signals: sigState({ seq: 1, designCreated: { n: 1, projectId: PID }, editor: editor({ loaded: false }) }) }))).toBe("pending");
  });
  it("is met when the creation happened after the step began", () => {
    expect(evaluate(ctx(2, { baseline: base({ seq: 0 }), signals: sigState({ seq: 1, designCreated: { n: 1, projectId: PID }, editor: editor() }) }))).toBe("met");
  });
  it("is 'already' when the design was created before the step began", () => {
    expect(evaluate(ctx(2, { baseline: base({ seq: 1 }), signals: sigState({ seq: 1, designCreated: { n: 1, projectId: PID }, editor: editor() }) }))).toBe("already");
  });
});

describe("step 3: the layer count rises", () => {
  it("does nothing for the wrong design or no change", () => {
    expect(evaluate(ctx(3, { projectId: "x" }))).toBe("pending");
    expect(evaluate(ctx(3, { signals: sigState({ editor: editor({ layerCount: 0 }) }) }))).toBe("pending");
  });
  it("is met when a layer is added after the step began", () => {
    expect(evaluate(ctx(3, { signals: sigState({ editor: editor({ layerCount: 1 }) }) }))).toBe("met");
  });
  it("is 'already' when a layer was there before", () => {
    expect(evaluate(ctx(3, { baseline: base({ layerCount: 2 }), signals: sigState({ editor: editor({ layerCount: 2 }) }) }))).toBe("already");
  });
  it("removing a layer is not progress", () => {
    expect(evaluate(ctx(3, { baseline: base({ layerCount: 2 }), signals: sigState({ editor: editor({ layerCount: 0 }) }) }))).toBe("pending");
  });
});

describe("a step that begins before the design is open takes its baseline from the design's first load", () => {
  it("layers that were already in the design never count as added or changed", () => {
    const none = base({ designId: null, layerCount: 0, layerHashes: {} });
    const opened = ctx(3, { baseline: none, signals: sigState({ editor: editor({ layerCount: 2, layerHashes: { a: 1, b: 2 } }) }) });
    expect(evaluate(opened)).toBe("pending"); // not baselined yet
    const seen = observe(opened);
    expect(seen).toMatchObject({ designId: PID, layerCount: 2, layerHashes: { a: 1, b: 2 } });
    expect(evaluate({ ...opened, baseline: seen })).toBe("already");
    const added = { ...opened, baseline: seen, signals: sigState({ editor: editor({ layerCount: 3, layerHashes: { a: 1, b: 2, c: 3 } }) }) };
    expect(evaluate(added)).toBe("met");
  });
  it("step 4 likewise: opening a design with existing layers is not a change", () => {
    const none = base({ designId: null, layerHashes: {} });
    const opened = ctx(4, { baseline: none, signals: sigState({ editor: editor({ layerCount: 1, layerHashes: { a: 7 } }) }) });
    const seen = observe(opened);
    expect(evaluate({ ...opened, baseline: seen })).toBe("pending");
    const changed = { ...opened, baseline: seen, signals: sigState({ editor: editor({ layerCount: 1, layerHashes: { a: 8 } }) }) };
    expect(evaluate(changed)).toBe("met");
  });
  it("a different design is never baselined for the tutorial's", () => {
    const none = base({ designId: null });
    const other = ctx(3, { baseline: none, signals: sigState({ editor: editor({ projectId: "other", layerCount: 5 }) }) });
    expect(observe(other).designId).toBeNull();
    expect(evaluate(other)).toBe("pending");
  });
});

describe("step 4: a property of an existing layer differs", () => {
  const before = { a: hashText('{"id":"a","x":1}') };
  it("is pending when nothing changed", () => {
    expect(evaluate(ctx(4, { baseline: base({ layerHashes: before }), signals: sigState({ editor: editor({ layerCount: 1, layerHashes: { ...before } }) }) }))).toBe("pending");
  });
  it("is met when an existing layer's hash changed", () => {
    const e = editor({ layerCount: 1, layerHashes: { a: hashText('{"id":"a","x":2}') } });
    expect(evaluate(ctx(4, { baseline: base({ layerHashes: before }), signals: sigState({ editor: e }) }))).toBe("met");
  });
  it("a new layer alone does not count", () => {
    const e = editor({ layerCount: 2, layerHashes: { ...before, b: 5 } });
    expect(layerPropertyChanged(base({ layerHashes: before }), e)).toBe(false);
    expect(evaluate(ctx(4, { baseline: base({ layerHashes: before }), signals: sigState({ editor: e }) }))).toBe("pending");
  });
  it("a removed layer alone does not count", () => {
    expect(layerPropertyChanged(base({ layerHashes: before }), editor({ layerHashes: {} }))).toBe(false);
  });
});

describe("step 5: saved after unsaved or saving", () => {
  it("is pending while unsaved, saving, in error or in conflict", () => {
    for (const saveState of ["unsaved", "saving", "error", "conflict"] as const) expect(evaluate(ctx(5, { baseline: base({ saveSeen: true }), signals: sigState({ editor: editor({ saveState }) }) }))).toBe("pending");
  });
  it("is met when it reads Saved after having been unsaved or saving", () => {
    expect(evaluate(ctx(5, { baseline: base({ saveSeen: true }) }))).toBe("met");
  });
  it("is 'already' when it was saved the whole time", () => {
    expect(evaluate(ctx(5, { baseline: base({ saveSeen: false }) }))).toBe("already");
  });
  it("observe records the unsaved or saving state during the step", () => {
    const c = ctx(5, { signals: sigState({ editor: editor({ saveState: "saving" }) }) });
    expect(observe(c).saveSeen).toBe(true);
    const calm = ctx(5);
    expect(observe(calm)).toBe(calm.baseline);
    expect(observe(ctx(4, { signals: sigState({ editor: editor({ saveState: "saving" }) }) })).saveSeen).toBe(false);
  });
});

describe("step 6: leave the editor, then reopen the same design", () => {
  it("is pending while still in the editor and the design was never left", () => {
    expect(evaluate(ctx(6))).toBe("pending");
  });
  it("observe notes leaving the tutorial design's editor", () => {
    expect(observe(ctx(6, { route: "/projects" })).leftEditor).toBe(true);
    expect(observe(ctx(6, { route: `/studio/design/${PID}` })).leftEditor).toBe(false);
    expect(observe(ctx(5, { route: "/projects" })).leftEditor).toBe(false);
  });
  it("is met when the same design loads again after leaving", () => {
    expect(evaluate(ctx(6, { baseline: base({ leftEditor: true }) }))).toBe("met");
  });
  it("a different design does not count", () => {
    expect(evaluate(ctx(6, { baseline: base({ leftEditor: true }), signals: sigState({ editor: editor({ projectId: "other" }) }) }))).toBe("pending");
  });
});

describe("step 7: a PNG is rendered and saved to a folder, in that order, after the step began", () => {
  const rendered = { n: 1, projectId: PID, mime: "image/png", bytes: 10 };
  const saved = { n: 2, projectId: PID, mime: "image/png", status: "ok" as const };
  it("is met with both events in order", () => {
    expect(evaluate(ctx(7, { signals: sigState({ seq: 2, exportRendered: rendered, exportSaved: saved }) }))).toBe("met");
  });
  it("cancelling the folder dialog does not complete the step", () => {
    expect(evaluate(ctx(7, { signals: sigState({ seq: 2, exportRendered: rendered, exportSaved: { ...saved, status: "cancelled" } }) }))).toBe("pending");
    expect(evaluate(ctx(7, { signals: sigState({ seq: 2, exportRendered: rendered, exportSaved: { ...saved, status: "error" } }) }))).toBe("pending");
  });
  it("saving without a render, or a render after the save, does not complete it", () => {
    expect(evaluate(ctx(7, { signals: sigState({ seq: 2, exportRendered: null, exportSaved: saved }) }))).toBe("pending");
    expect(evaluate(ctx(7, { signals: sigState({ seq: 2, exportRendered: { ...rendered, n: 3 }, exportSaved: saved }) }))).toBe("pending");
  });
  it("events from before the step began do not count", () => {
    expect(evaluate(ctx(7, { baseline: base({ seq: 2 }), signals: sigState({ seq: 2, exportRendered: rendered, exportSaved: saved }) }))).toBe("pending");
  });
  it("a JPEG does not complete it", () => {
    expect(evaluate(ctx(7, { signals: sigState({ seq: 2, exportRendered: { ...rendered, mime: "image/jpeg" }, exportSaved: { ...saved, mime: "image/jpeg" } }) }))).toBe("pending");
  });
  it("an export of another design does not count", () => {
    expect(evaluate(ctx(7, { signals: sigState({ seq: 2, exportRendered: { ...rendered, projectId: "other" }, exportSaved: { ...saved, projectId: "other" } }) }))).toBe("pending");
  });
});

describe("a step never completes from time alone", () => {
  it("doing nothing leaves every step pending", () => {
    for (let step = 1; step <= TOTAL_STEPS; step++) {
      const quiet = ctx(step, { signals: sigState({ editor: editor({ saveState: "saved" }) }), baseline: base({ saveSeen: false }) });
      expect(evaluate(quiet) === "met", `step ${step}`).toBe(false);
    }
  });
});

describe("hints", () => {
  const withEditor = (e: Partial<EditorSnapshot>, step: number, extra: Partial<Context> = {}) => ctx(step, { signals: sigState({ editor: editor(e) }), ...extra });

  it("says when the design is still loading, and when nothing is selected", () => {
    expect(hintFor(withEditor({ loaded: false }, 3), false).text).toBe(strings.hints.waitingToLoad);
    expect(hintFor(withEditor({ selectedId: null }, 4), false).text).toBe(strings.hints.selectFirst);
    expect(hintFor(withEditor({ selectedId: "a" }, 4), false).text).toBeNull();
  });
  it("shows the app's own message when saving failed, and does not advance", () => {
    expect(hintFor(withEditor({ saveState: "error", error: "Disk full." }, 5), false).text).toBe("Your work isn't saved yet. Disk full. Press Save to try again.");
    expect(hintFor(withEditor({ saveState: "conflict" }, 5), false).text).toContain("Press Save to try again");
  });
  it("says so when the tutorial design cannot be opened", () => {
    const c = ctx(6, { signals: sigState({ editor: { ...EMPTY_EDITOR, error: "Not found" } }) });
    expect(hintFor(c, false).text).toBe(strings.hints.designMissing);
  });
  it("explains a cancelled or failed export and a wrong format", () => {
    const rendered = { n: 1, projectId: PID, mime: "image/png", bytes: 1 };
    expect(hintFor(ctx(7, { signals: sigState({ seq: 2, exportRendered: rendered, exportSaved: { n: 2, projectId: PID, mime: "image/png", status: "cancelled" } }) }), false).text).toBe(strings.hints.exportCancelled);
    expect(hintFor(ctx(7, { signals: sigState({ seq: 2, exportRendered: rendered, exportSaved: { n: 2, projectId: PID, mime: "image/png", status: "error", message: "Access denied." } }) }), false).text).toContain("Access denied.");
    expect(hintFor(ctx(7, { signals: sigState({ seq: 1, exportRendered: { ...rendered, mime: "image/jpeg" } }) }), false).text).toBe(strings.hints.exportWrongType);
  });
  it("reports a failed creation on step 2 with the app's message", () => {
    const c = ctx(2, { signals: sigState({ seq: 1, createFailed: { n: 1, message: "Server unavailable." } }), route: "/studio/design" });
    expect(hintFor(c, false).text).toContain("Server unavailable.");
  });
  it("offers Take me there when the target is missing", () => {
    expect(hintFor(ctx(3), true)).toEqual({ text: strings.notFound, recover: true });
    expect(hintFor(ctx(3), false)).toEqual({ text: null, recover: false });
  });
});

describe("routes", () => {
  it("Take me there goes to the right place", () => {
    expect(routeForStep(1, null)).toBe("/");
    expect(routeForStep(2, null)).toBe("/studio/design");
    expect(routeForStep(3, PID)).toBe(`/studio/design/${PID}`);
    expect(routeForStep(3, null)).toBe("/studio/design");
    expect(routeForStep(6, PID)).toBe("/projects");
    expect(routeForStep(7, PID)).toBe(`/studio/design/${PID}`);
    expect(editorRouteFor(null)).toBeNull();
    expect(inTutorialEditor(`/studio/design/${PID}`, PID)).toBe(true);
    expect(inTutorialEditor("/projects", PID)).toBe(false);
    expect(inTutorialEditor(`/studio/design/${PID}`, null)).toBe(false);
  });
});

describe("signals", () => {
  it("newBaseline copies what the editor shows now", () => {
    const s = createSignals();
    s.publishEditor(editor({ layerCount: 2, layerHashes: { a: 1 }, saveState: "unsaved" }));
    s.designCreated(PID);
    const b = newBaseline(s.get());
    expect(b).toEqual({ seq: 1, designId: PID, layerCount: 2, layerHashes: { a: 1 }, saveSeen: true, leftEditor: false });
    expect(b.layerHashes).not.toBe(s.get().editor.layerHashes);
  });
  it("events get increasing sequence numbers and notify listeners", () => {
    const s = createSignals();
    let calls = 0;
    const off = s.subscribe(() => calls++);
    s.designCreated("a");
    s.exportRendered({ projectId: "a", mime: "image/png", bytes: 1 });
    s.exportSaved({ projectId: "a", mime: "image/png", status: "ok" });
    expect(s.get().designCreated!.n).toBe(1);
    expect(s.get().exportRendered!.n).toBe(2);
    expect(s.get().exportSaved!.n).toBe(3);
    expect(calls).toBe(3);
    off();
    s.designCreateFailed("x".repeat(500));
    expect(calls).toBe(3);
    expect(s.get().createFailed!.message).toHaveLength(200);
  });
  it("a failing listener does not stop the others or throw", () => {
    const s = createSignals();
    let ok = 0;
    s.subscribe(() => {
      throw new Error("boom");
    });
    s.subscribe(() => ok++);
    expect(() => s.designCreated("a")).not.toThrow();
    expect(ok).toBe(1);
  });
  it("fingerprints change with any property and carry no content", () => {
    const a = hashLayers([{ id: "a", x: 1, text: "secret words" } as never]);
    const b = hashLayers([{ id: "a", x: 2, text: "secret words" } as never]);
    expect(a.a).not.toBe(b.a);
    expect(Object.keys(a)).toEqual(["a"]);
    expect(typeof a.a).toBe("number");
    expect(hashLayers(null)).toEqual({});
  });
});
