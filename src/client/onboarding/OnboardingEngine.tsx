import { Component, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.js";
import { onboarding } from "./controller.js";
import { CompletionPanel, ResumePrompt, WelcomePanel } from "./Panels.js";
import { focusHelpButton, StepLayer } from "./StepLayer.js";
import { signals } from "./signals.js";
import { evaluate, newBaseline, observe, stepDefinition, type Baseline } from "./steps.js";
import { strings } from "./strings.js";
import { TOTAL_STEPS } from "./state.js";
import "./onboarding.css";

/** How long a verified step shows "Done" before the next one appears. Display only: the step is already verified. */
export const DWELL_MS = 1500;

/** Everything the tutorial draws lives in two hosts on <body>: one first (the "Go to tutorial step" link) and one last. */
function useHosts(): { first: HTMLElement; last: HTMLElement } {
  const [hosts] = useState(() => ({ first: document.createElement("div"), last: document.createElement("div") }));
  useEffect(() => {
    hosts.first.setAttribute("data-onb-host", "first");
    hosts.last.setAttribute("data-onb-host", "last");
    document.body.prepend(hosts.first);
    document.body.append(hosts.last);
    return () => {
      hosts.first.remove();
      hosts.last.remove();
    };
  }, [hosts]);
  return hosts;
}

/** True while some other dialog (a confirmation, a picker) is open: the tutorial hides rather than competing with it. */
function useOtherModalOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const check = () => {
      const dialogs = Array.from(document.querySelectorAll('[aria-modal="true"]'));
      setOpen(dialogs.some((d) => !d.closest(".binhi-onboarding")));
    };
    check();
    const mo = new MutationObserver(check);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);
  return open;
}

function TutorialSurfaces() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const snap = useSyncExternalStore(onboarding.subscribe, onboarding.getSnapshot);
  const sig = useSyncExternalStore(signals.subscribe, signals.get);
  const hosts = useHosts();
  const otherModal = useOtherModalOpen();
  const route = location.pathname;
  const { state } = snap;
  const baseline = useRef<Baseline>(newBaseline(sig));
  /** What the page looked like when the previous step was verified: a change made while "Done" was showing still counts for the next step. */
  const carry = useRef<{ forStep: number; baseline: Baseline } | null>(null);
  const focusConsumed = useRef(0);

  useEffect(() => {
    onboarding.navigate = navigate;
    return () => {
      onboarding.navigate = null;
    };
  }, [navigate]);

  useEffect(() => {
    onboarding.attachUser(user?.id ?? null);
  }, [user?.id]);

  const running = snap.enabled && !!user && state.status === "IN_PROGRESS" && !snap.paused;

  // A step starts: remember what the page looked like, so only what changes afterwards counts.
  useEffect(() => {
    if (!running) return;
    const carried = carry.current;
    carry.current = null;
    baseline.current = carried && carried.forStep === state.step ? carried.baseline : newBaseline(signals.get());
  }, [running, state.step]);

  // Verify from observed state. Never from a timer or a click-through.
  useEffect(() => {
    if (!running) return;
    const ctx = { step: state.step, route, projectId: state.projectId, signals: sig, baseline: baseline.current };
    baseline.current = observe(ctx);
    if (state.verified.includes(state.step)) return;
    if (evaluate({ ...ctx, baseline: baseline.current }) === "met") {
      if (state.step < TOTAL_STEPS) carry.current = { forStep: state.step + 1, baseline: newBaseline(sig) };
      onboarding.verify(state.step, state.step === 2 ? sig.editor.projectId : undefined, state.step < TOTAL_STEPS);
    }
  }, [running, sig, route, state.step, state.projectId, state.verified]);

  // After a verified step, "Done" stays visible for a moment, then the next step appears.
  useEffect(() => {
    if (!running || snap.dwellStep !== state.step || state.step >= TOTAL_STEPS) return;
    const timer = window.setTimeout(() => onboarding.next(), DWELL_MS);
    return () => window.clearTimeout(timer);
  }, [running, snap.dwellStep, state.step]);

  // Screen-reader announcements: the step when it appears, and "Done" when it is verified.
  useEffect(() => {
    if (running) onboarding.announce(strings.card.liveStep(state.step, TOTAL_STEPS, stepDefinition(state.step).title));
  }, [running, state.step]);
  useEffect(() => {
    if (running && snap.dwellStep === state.step) onboarding.announce(strings.card.liveDone(stepDefinition(state.step).done));
  }, [running, snap.dwellStep, state.step]);
  useEffect(() => {
    if (snap.enabled && state.status === "IN_PROGRESS" && snap.resumePromptPending && route === "/") onboarding.announce(strings.resume.prompt(state.step));
  }, [snap.enabled, snap.resumePromptPending, state.status, state.step, route]);

  const active = snap.enabled && !!user;
  const welcome = active && state.status === "NOT_STARTED" && route === "/" && !otherModal;
  const resumePrompt = active && state.status === "IN_PROGRESS" && snap.resumePromptPending && route === "/" && !otherModal;
  const card = active && running && !otherModal;
  const completion = active && snap.completionOpen;
  const solid = snap.prefs.reduceTransparency ? "true" : undefined;

  const goToStep = (e: { preventDefault: () => void }) => {
    e.preventDefault();
    document.getElementById("onb-card-title")?.focus();
  };

  return (
    <>
      {createPortal(
        <div className="binhi-onboarding" data-solid={solid}>
          {card ? <a href="#onb-card" className="onb-skiplink" onClick={goToStep}>{strings.card.goToStep}</a> : null}
        </div>,
        hosts.first,
      )}
      {createPortal(
        <div className="binhi-onboarding" data-solid={solid}>
          <div className="onb-live" role="status" aria-live="polite" aria-atomic="true" data-onb="live" key={snap.liveId}>{snap.live}</div>
          {welcome ? <WelcomePanel onStart={() => onboarding.start()} onSkip={() => onboarding.skipTutorial()} /> : null}
          {completion ? (
            <CompletionPanel
              onContinue={() => onboarding.closeCompletion()}
              onExplore={() => {
                onboarding.closeCompletion();
                navigate("/");
              }}
            />
          ) : null}
          {resumePrompt ? <ResumePrompt step={state.step} onResume={() => onboarding.resume()} onStartOver={() => onboarding.restart()} onNotNow={() => { onboarding.dismissResumePrompt(); focusHelpButton(); }} /> : null}
          {card ? <StepLayer snap={snap} sig={sig} route={route} baseline={baseline.current} focusConsumed={focusConsumed} /> : null}
        </div>,
        hosts.last,
      )}
    </>
  );
}

/** Any error inside the tutorial's own interface hides it for the session. The application is never affected. */
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    onboarding.fail(error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Mounted next to the application: directly by BINHI Desktop, and by StudioOnboarding on the web. */
export function OnboardingEngine() {
  return (
    <Boundary>
      <TutorialSurfaces />
    </Boundary>
  );
}
