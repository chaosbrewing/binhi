/**
 * BINHI-ONBOARD-001: the seven steps, as pure data and pure functions.
 *
 * A step advances only on observed application state (`evaluate`), never on a
 * timer or a click-through. The one informational step (1) advances on Next.
 * Everything that reads the page lives in targets.ts, so this file is
 * unit-testable without a browser.
 */
import { strings } from "./strings.js";
import { TOTAL_STEPS } from "./state.js";
import type { EditorSnapshot, SignalState } from "./signals.js";

export type StepNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface StepDefinition {
  n: StepNumber;
  title: string;
  body: string;
  done: string;
  /** True when pressing Next is itself the step (nothing to observe). */
  informational: boolean;
}

export const STEPS: readonly StepDefinition[] = strings.steps.map((s, i) => ({ n: (i + 1) as StepNumber, title: s.title, body: s.body, done: s.done, informational: i === 0 }));

export function stepDefinition(n: number): StepDefinition {
  return STEPS[Math.max(1, Math.min(TOTAL_STEPS, n)) - 1]!;
}

/** What a step noticed since it began. Rebuilt whenever a step starts. */
export interface Baseline {
  /** Signal sequence number when the step began; only newer events count. */
  seq: number;
  /** The design that layerCount and layerHashes describe; null when no design was open when the step began (they are then taken from the first load of the tutorial's design, so layers that were already there never count as added or changed). */
  designId: string | null;
  layerCount: number;
  layerHashes: Record<string, number>;
  /** Step 5: the save state was unsaved or saving at some point during the step. */
  saveSeen: boolean;
  /** Step 6: the person left the tutorial design's editor during the step. */
  leftEditor: boolean;
}

export function newBaseline(signals: SignalState): Baseline {
  const e = signals.editor;
  return {
    seq: signals.seq,
    designId: e.loaded ? e.projectId : null,
    layerCount: e.layerCount,
    layerHashes: { ...e.layerHashes },
    saveSeen: e.saveState === "unsaved" || e.saveState === "saving",
    leftEditor: false,
  };
}

export interface Context {
  step: number;
  route: string;
  /** The design the tutorial created (from state), or null before step 2. */
  projectId: string | null;
  signals: SignalState;
  baseline: Baseline;
}

export function editorRouteFor(projectId: string | null): string | null {
  return projectId ? `/studio/design/${projectId}` : null;
}

export function inTutorialEditor(route: string, projectId: string | null): boolean {
  return projectId !== null && route === `/studio/design/${projectId}`;
}

/** Folds what the page shows now into the baseline (monotonic: flags only go from false to true). */
export function observe(ctx: Context): Baseline {
  const b = ctx.baseline;
  const e = ctx.signals.editor;
  let { saveSeen, leftEditor, designId, layerCount, layerHashes } = b;
  if ((ctx.step === 3 || ctx.step === 4) && sameDesign(e, ctx.projectId) && designId !== e.projectId) {
    designId = e.projectId;
    layerCount = e.layerCount;
    layerHashes = { ...e.layerHashes };
  }
  if (ctx.step === 5 && (e.saveState === "unsaved" || e.saveState === "saving")) saveSeen = true;
  if (ctx.step === 6 && ctx.projectId !== null && !inTutorialEditor(ctx.route, ctx.projectId)) leftEditor = true;
  return saveSeen === b.saveSeen && leftEditor === b.leftEditor && designId === b.designId ? b : { ...b, saveSeen, leftEditor, designId, layerCount, layerHashes };
}

function sameDesign(e: EditorSnapshot, projectId: string | null): boolean {
  return e.loaded && e.projectId !== null && e.projectId === projectId;
}

/** A layer that existed when step 4 began now differs from how it was. New layers do not count. */
export function layerPropertyChanged(baseline: Baseline, current: EditorSnapshot): boolean {
  for (const [id, hash] of Object.entries(baseline.layerHashes)) {
    const now = current.layerHashes[id];
    if (now !== undefined && now !== hash) return true;
  }
  return false;
}

/**
 * "met": the step's own condition became true while the step was active.
 * "already": the condition is true but was true before the step began (the
 * person did the task early); the card then offers Next instead of moving on.
 * "pending": not yet. Step 1 is informational and is never met on its own.
 */
export type Verdict = "met" | "already" | "pending";

export function evaluate(ctx: Context): Verdict {
  const { signals, baseline } = ctx;
  const e = signals.editor;
  switch (ctx.step) {
    case 1:
      return "pending";
    case 2: {
      // A design the person created in this session, open in the editor.
      const created = signals.designCreated;
      if (!created || !e.loaded || e.projectId !== created.projectId) return "pending";
      return created.n > baseline.seq ? "met" : "already";
    }
    case 3: {
      if (!sameDesign(e, ctx.projectId) || baseline.designId !== e.projectId) return "pending";
      if (e.layerCount > baseline.layerCount) return "met";
      return e.layerCount > 0 ? "already" : "pending";
    }
    case 4: {
      if (!sameDesign(e, ctx.projectId) || baseline.designId !== e.projectId) return "pending";
      return layerPropertyChanged(baseline, e) ? "met" : "pending";
    }
    case 5: {
      if (!sameDesign(e, ctx.projectId)) return "pending";
      if (e.saveState !== "saved") return "pending";
      return baseline.saveSeen ? "met" : "already";
    }
    case 6:
      return baseline.leftEditor && sameDesign(e, ctx.projectId) ? "met" : "pending";
    case 7: {
      const r = signals.exportRendered;
      const s = signals.exportSaved;
      if (!r || !s || s.status !== "ok") return "pending";
      if (r.n <= baseline.seq || s.n <= r.n) return "pending";
      if (r.mime !== "image/png" || s.mime !== "image/png") return "pending";
      if (ctx.projectId !== null && (r.projectId !== ctx.projectId || s.projectId !== ctx.projectId)) return "pending";
      return "met";
    }
    default:
      return "pending";
  }
}

/** Where "Take me there" goes for each step. */
export function routeForStep(step: number, projectId: string | null): string {
  switch (step) {
    case 1:
      return "/";
    case 2:
      return "/studio/design";
    case 6:
      return projectId ? "/projects" : "/studio/design";
    default:
      return editorRouteFor(projectId) ?? "/studio/design";
  }
}

export interface Hint {
  /** Words shown under the step text; null when there is nothing to add. */
  text: string | null;
  /** Show "Take me there" with it. */
  recover: boolean;
}

/** State-dependent help under the step text. Pure so the wording rules are tested. */
export function hintFor(ctx: Context, targetMissing: boolean): Hint {
  const e = ctx.signals.editor;
  const here = ctx.route;
  const onEditor = /^\/studio\/design\/[^/]+$/.test(here);
  switch (ctx.step) {
    case 2:
      if (ctx.signals.createFailed && ctx.signals.createFailed.n > ctx.baseline.seq) return { text: strings.hints.createFailed(ctx.signals.createFailed.message), recover: false };
      break;
    case 3:
      if (onEditor && !e.loaded) return { text: strings.hints.waitingToLoad, recover: false };
      break;
    case 4:
      if (onEditor && e.loaded && e.selectedId === null) return { text: strings.hints.selectFirst, recover: false };
      break;
    case 5:
      if (e.saveState === "error" || e.saveState === "conflict") return { text: strings.hints.notSaved(e.error), recover: false };
      break;
    case 6:
      if (inTutorialEditor(here, ctx.projectId) && !e.loaded && e.error) return { text: strings.hints.designMissing, recover: false };
      break;
    case 7: {
      const s = ctx.signals.exportSaved;
      const r = ctx.signals.exportRendered;
      if (r && r.n > ctx.baseline.seq && r.mime !== "image/png") return { text: strings.hints.exportWrongType, recover: false };
      if (s && s.n > ctx.baseline.seq) {
        if (s.status === "cancelled") return { text: strings.hints.exportCancelled, recover: false };
        if (s.status === "error") return { text: strings.hints.exportError(s.message ?? null), recover: false };
      }
      break;
    }
  }
  if (targetMissing) return { text: strings.notFound, recover: true };
  return { text: null, recover: false };
}
