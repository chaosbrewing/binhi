/**
 * BINHI-ONBOARD-001: the tutorial's controller.
 *
 * A small external store (no React inside) so that the Help button in the app
 * can read and drive the tutorial without a React context wrapped around the
 * application. If the tutorial's own interface ever throws, the controller is
 * marked broken, every tutorial surface disappears, and the application itself
 * is not affected.
 *
 * Persistence: after every state change, via OnboardingStorage (localStorage,
 * memory fallback). Nothing here makes a network request.
 */
import { reduce, initialState, type Action, type OnboardingState } from "./state.js";
import { OnboardingStorage, DEFAULT_PREFS, type Prefs } from "./storage.js";

export interface ControllerSnapshot {
  /** Someone is signed in (on the desktop, a local profile is open) and the tutorial is neither disabled nor broken. */
  enabled: boolean;
  userId: string | null;
  state: OnboardingState;
  /** IN_PROGRESS but not showing a card (Exit, or just started the app). */
  paused: boolean;
  /** The Resume prompt is waiting to be shown once on Today. */
  resumePromptPending: boolean;
  completionOpen: boolean;
  /** Set when a step was just verified: the card shows Done briefly, then moves on. */
  dwellStep: number | null;
  prefs: Prefs;
  broken: boolean;
  /** Increases whenever the card should take keyboard focus (start, resume), never when a step advances by itself. */
  focusCardRequest: number;
  /** Text for the polite live region; `liveId` changes so the same text is announced again. */
  live: string;
  liveId: number;
}

type Listener = () => void;

export class OnboardingController {
  private snap: ControllerSnapshot;
  private listeners = new Set<Listener>();
  /** Set by the engine; used by "Take me there". */
  navigate: ((to: string) => void) | null = null;

  constructor(private readonly storage: OnboardingStorage = new OnboardingStorage()) {
    this.snap = {
      enabled: false,
      userId: null,
      state: initialState(),
      paused: false,
      resumePromptPending: false,
      completionOpen: false,
      dwellStep: null,
      prefs: { ...DEFAULT_PREFS },
      broken: false,
      focusCardRequest: 0,
      live: "",
      liveId: 0,
    };
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): ControllerSnapshot => this.snap;

  private set(patch: Partial<ControllerSnapshot>): void {
    this.snap = { ...this.snap, ...patch };
    for (const l of [...this.listeners]) l();
  }

  /** Called when the signed-in user (on the desktop, the local profile) appears, changes or goes away. */
  attachUser(userId: string | null): void {
    if (!userId) {
      this.set({ enabled: false, userId: null, state: initialState(), paused: false, resumePromptPending: false, completionOpen: false, dwellStep: null });
      return;
    }
    const prefs = this.storage.loadPrefs();
    const disabled = this.storage.isDisabled();
    const state = this.storage.loadState(userId);
    const inProgress = state.status === "IN_PROGRESS";
    this.set({
      enabled: !disabled && !this.snap.broken,
      userId,
      state,
      prefs,
      paused: inProgress,
      resumePromptPending: inProgress,
      completionOpen: false,
      dwellStep: null,
    });
  }

  private apply(action: Action, extra: Partial<ControllerSnapshot> = {}): void {
    const before = this.snap.state;
    const after = reduce(before, action);
    if (after === before && Object.keys(extra).length === 0) return;
    if (after !== before && this.snap.userId) this.storage.saveState(this.snap.userId, after);
    const completed = before.status !== "COMPLETED" && after.status === "COMPLETED";
    this.set({ state: after, completionOpen: completed ? true : this.snap.completionOpen, ...extra });
  }

  announce(text: string): void {
    this.set({ live: text, liveId: this.snap.liveId + 1 });
  }

  /** Welcome's Start Tutorial. */
  start(): void {
    this.apply({ type: "start" }, { paused: false, resumePromptPending: false, dwellStep: null, focusCardRequest: this.snap.focusCardRequest + 1 });
  }

  /** Replay, Restart, or Start from Help: always step 1, no project touched. */
  restart(): void {
    this.apply({ type: "restart" }, { paused: false, resumePromptPending: false, completionOpen: false, dwellStep: null, focusCardRequest: this.snap.focusCardRequest + 1 });
  }

  skipTutorial(): void {
    this.apply({ type: "skipTutorial" }, { paused: false, resumePromptPending: false, dwellStep: null });
  }

  /** Exit: pause. The status and the step stay. */
  exit(): void {
    if (this.snap.state.status !== "IN_PROGRESS") return;
    this.set({ paused: true, resumePromptPending: false, dwellStep: null });
  }

  resume(): void {
    if (this.snap.state.status !== "IN_PROGRESS") return;
    this.set({ paused: false, resumePromptPending: false, focusCardRequest: this.snap.focusCardRequest + 1 });
  }

  dismissResumePrompt(): void {
    this.set({ resumePromptPending: false });
  }

  /** Records that a step's state was observed. `dwell` shows Done for a moment before moving on. */
  verify(step: number, projectId?: string | null, dwell = false): void {
    this.apply({ type: "verify", step, projectId }, { dwellStep: dwell ? step : null });
  }

  /** Moves on. Ignored unless the current step is verified. */
  next(): void {
    this.apply({ type: "next" }, { dwellStep: null });
  }

  /** Next pressed on a step that is informational or already true: verify it, then move on. */
  advance(projectId?: string | null): void {
    const step = this.snap.state.step;
    this.apply({ type: "verify", step, projectId }, { dwellStep: null });
    this.apply({ type: "next" }, { dwellStep: null });
  }

  back(): void {
    this.apply({ type: "back" }, { dwellStep: null });
  }

  skipStep(): void {
    this.apply({ type: "skipStep" }, { dwellStep: null });
  }

  closeCompletion(): void {
    this.set({ completionOpen: false });
  }

  setReduceTransparency(value: boolean): void {
    const prefs = { ...this.snap.prefs, reduceTransparency: value };
    this.storage.savePrefs(prefs);
    this.set({ prefs });
  }

  /** The tutorial's own interface threw: hide it for the session; the application carries on. */
  fail(error: unknown): void {
    if (this.snap.broken) return;
    console.warn("BINHI tutorial: stopped for this session after an error; the application is not affected.", error instanceof Error ? error.message : String(error));
    this.set({ broken: true, enabled: false, paused: true, completionOpen: false, resumePromptPending: false, dwellStep: null });
  }
}

/** The application's one controller. */
export const onboarding = new OnboardingController();
