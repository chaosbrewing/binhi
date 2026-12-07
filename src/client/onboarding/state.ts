/**
 * BINHI-ONBOARD-001: the tutorial's pure state machine.
 *
 * No React, no storage, no clock of its own: every transition is a pure
 * function so each one can be unit-tested. Invalid transitions are ignored
 * (the same state object is returned), never thrown into the interface.
 *
 * Only the fields below are ever stored. Nothing about a project's content is
 * kept here, only the id of the design the tutorial created (so Resume and Back
 * can check that it still opens).
 */
export const SCHEMA_VERSION = 1 as const;
export const TOTAL_STEPS = 7;

export type Status = "NOT_STARTED" | "IN_PROGRESS" | "SKIPPED" | "COMPLETED";

export interface OnboardingState {
  v: typeof SCHEMA_VERSION;
  status: Status;
  /** 1..TOTAL_STEPS; meaningful while IN_PROGRESS, kept for information otherwise. */
  step: number;
  projectId: string | null;
  /** Steps whose application state was observed (never set by a click-through or a timer). */
  verified: number[];
  /** Steps the person chose to skip. A skipped step is never counted as verified. */
  skipped: number[];
  updatedAt: string;
}

export type Action =
  | { type: "start" }
  | { type: "restart" }
  | { type: "skipTutorial" }
  | { type: "verify"; step: number; projectId?: string | null }
  | { type: "next" }
  | { type: "back" }
  | { type: "skipStep" }
  | { type: "setProject"; projectId: string | null };

export function initialState(now: string = new Date().toISOString()): OnboardingState {
  return { v: SCHEMA_VERSION, status: "NOT_STARTED", step: 1, projectId: null, verified: [], skipped: [], updatedAt: now };
}

const STATUSES: readonly Status[] = ["NOT_STARTED", "IN_PROGRESS", "SKIPPED", "COMPLETED"];

function isStepList(value: unknown): value is number[] {
  return Array.isArray(value) && value.length <= TOTAL_STEPS && value.every((n) => Number.isInteger(n) && n >= 1 && n <= TOTAL_STEPS);
}

/**
 * Strict shape check for a value read back from storage. Anything unexpected
 * (wrong version, extra or missing fields, out-of-range numbers) returns null,
 * and the caller treats that as NOT_STARTED.
 */
export function parseState(value: unknown): OnboardingState | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  const keys = Object.keys(o).sort().join(",");
  if (keys !== "projectId,skipped,status,step,updatedAt,v,verified") return null;
  if (o.v !== SCHEMA_VERSION) return null;
  if (typeof o.status !== "string" || !STATUSES.includes(o.status as Status)) return null;
  if (typeof o.step !== "number" || !Number.isInteger(o.step) || o.step < 1 || o.step > TOTAL_STEPS) return null;
  if (o.projectId !== null && (typeof o.projectId !== "string" || o.projectId.length === 0 || o.projectId.length > 200)) return null;
  if (!isStepList(o.verified) || !isStepList(o.skipped)) return null;
  if (typeof o.updatedAt !== "string" || o.updatedAt.length > 40) return null;
  return {
    v: SCHEMA_VERSION,
    status: o.status as Status,
    step: o.step,
    projectId: o.projectId as string | null,
    verified: [...(o.verified as number[])],
    skipped: [...(o.skipped as number[])],
    updatedAt: o.updatedAt,
  };
}

export function allVerified(state: OnboardingState): boolean {
  for (let n = 1; n <= TOTAL_STEPS; n++) if (!state.verified.includes(n)) return false;
  return true;
}

function touch(state: OnboardingState, patch: Partial<OnboardingState>, now: string): OnboardingState {
  return { ...state, ...patch, updatedAt: now };
}

/** What a finished walk-through counts as: COMPLETED only when all seven steps were verified. */
function finish(state: OnboardingState, now: string): OnboardingState {
  return touch(state, { status: allVerified(state) ? "COMPLETED" : "SKIPPED" }, now);
}

export function reduce(state: OnboardingState, action: Action, now: string = new Date().toISOString()): OnboardingState {
  switch (action.type) {
    case "start":
      if (state.status !== "NOT_STARTED") return state;
      return touch(state, { status: "IN_PROGRESS", step: 1, projectId: null, verified: [], skipped: [] }, now);
    case "restart":
      // Replay (after SKIPPED or COMPLETED), Restart (while IN_PROGRESS) and Start from Help (NOT_STARTED).
      return touch(state, { status: "IN_PROGRESS", step: 1, projectId: null, verified: [], skipped: [] }, now);
    case "skipTutorial":
      if (state.status !== "NOT_STARTED" && state.status !== "IN_PROGRESS") return state;
      return touch(state, { status: "SKIPPED" }, now);
    case "verify": {
      if (state.status !== "IN_PROGRESS" || action.step !== state.step) return state;
      const verified = state.verified.includes(action.step) ? state.verified : [...state.verified, action.step].sort((a, b) => a - b);
      const skipped = state.skipped.filter((n) => n !== action.step);
      const projectId = action.projectId === undefined ? state.projectId : action.projectId;
      const next = touch(state, { verified, skipped, projectId }, now);
      // The last step ends the walk-through the moment it is verified.
      return action.step === TOTAL_STEPS ? finish(next, now) : next;
    }
    case "next":
      // Advancing needs the current step to be verified: nothing moves on a click alone.
      if (state.status !== "IN_PROGRESS" || state.step >= TOTAL_STEPS || !state.verified.includes(state.step)) return state;
      return touch(state, { step: state.step + 1 }, now);
    case "back":
      if (state.status !== "IN_PROGRESS" || state.step <= 1) return state;
      return touch(state, { step: state.step - 1 }, now);
    case "skipStep": {
      if (state.status !== "IN_PROGRESS") return state;
      const skipped = state.verified.includes(state.step) || state.skipped.includes(state.step) ? state.skipped : [...state.skipped, state.step].sort((a, b) => a - b);
      const next = touch(state, { skipped }, now);
      return state.step >= TOTAL_STEPS ? finish(next, now) : touch(next, { step: state.step + 1 }, now);
    }
    case "setProject":
      if (state.status !== "IN_PROGRESS") return state;
      return touch(state, { projectId: action.projectId }, now);
    default:
      return state;
  }
}

/** Words for Help's "Tutorial status" line. */
export function describeStatus(state: OnboardingState): string {
  switch (state.status) {
    case "NOT_STARTED":
      return "Not started";
    case "IN_PROGRESS":
      return `Step ${state.step} of ${TOTAL_STEPS}`;
    case "COMPLETED":
      return "Completed";
    case "SKIPPED":
      return state.verified.length > 0 ? `Finished with skipped steps (${state.verified.length} of ${TOTAL_STEPS} done)` : "Skipped";
  }
}
