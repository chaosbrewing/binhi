import { useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from "react";
import { onboarding, type ControllerSnapshot } from "./controller.js";
import { CheckIcon, CloseIcon, SpotlightRing } from "./Panels.js";
import type { SignalState } from "./signals.js";
import { evaluate, hintFor, routeForStep, stepDefinition, type Baseline, type Context } from "./steps.js";
import { strings } from "./strings.js";
import { TOTAL_STEPS } from "./state.js";
import { boxOf, choosePlacement, locateTarget, type Box, type Placement } from "./targets.js";
import { useTarget } from "./useTarget.js";

export function focusHelpButton(): void {
  document.getElementById("onb-help-button")?.focus();
}

/**
 * The step card and its spotlight ring. The card never blocks the page: it is
 * not modal, the ring ignores the pointer, and Tab leaves the card into the page.
 */
export function StepLayer({ snap, sig, route, baseline, focusConsumed }: { snap: ControllerSnapshot; sig: SignalState; route: string; baseline: Baseline; focusConsumed: MutableRefObject<number> }) {
  const { state } = snap;
  const def = stepDefinition(state.step);
  const verified = state.verified.includes(state.step);
  const hasSelection = sig.editor.selectedId !== null;
  const ctx: Context = { step: state.step, route, projectId: state.projectId, signals: sig, baseline };
  const verdict = verified ? "met" : evaluate(ctx);

  const target = useTarget(() => locateTarget(state.step, route, state.projectId, hasSelection), `${state.step}|${route}|${state.projectId}|${hasSelection}`);
  let hint = target.closed ? { text: strings.hints.sidebarClosed, recover: false } : hintFor(ctx, target.missing);
  if (!hint.text && verdict === "already") hint = { text: strings.card.alreadyDone, recover: false };

  const cardRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [pos, setPos] = useState<Placement>({ left: 16, top: 16 });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    document.addEventListener("focusin", bump);
    window.addEventListener("resize", bump);
    return () => {
      document.removeEventListener("focusin", bump);
      window.removeEventListener("resize", bump);
    };
  }, []);

  // Placement: beside the target, off the artboard, and never over the element that has keyboard focus.
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const place = () => {
      const avoid: Box[] = [];
      const artboard = document.querySelector(".design-artboard-wrap");
      if (artboard) avoid.push(boxOf(artboard));
      const focused = document.activeElement;
      if (focused && focused !== document.body && !el.contains(focused)) avoid.push(boxOf(focused));
      const next = choosePlacement({ width: el.offsetWidth, height: el.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, target.box, avoid);
      setPos((p) => (p.left === next.left && p.top === next.top ? p : next));
    };
    place();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [target.box, tick, hint.text, state.step, verified]);

  // Focus moves into the card only when the person starts or resumes, never when a step advances by itself.
  useEffect(() => {
    if (snap.focusCardRequest > focusConsumed.current) {
      focusConsumed.current = snap.focusCardRequest;
      headingRef.current?.focus();
    }
  }, [snap.focusCardRequest, state.step, focusConsumed]);

  const canNext = state.step < TOTAL_STEPS && (def.informational || verified || verdict === "already");
  const advance = () => onboarding.advance(state.step === 2 ? sig.editor.projectId : undefined);
  const pause = () => {
    onboarding.exit();
    focusHelpButton();
  };

  return (
    <>
      <SpotlightRing box={target.box} radius={target.radius} />
      <section
        ref={cardRef}
        id="onb-card"
        className="onb-card onb-shell"
        role="dialog"
        aria-modal="false"
        aria-labelledby="onb-card-title"
        aria-describedby="onb-card-body"
        data-step={state.step}
        style={{ left: pos.left, top: pos.top }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            pause();
          }
        }}
      >
        <div className="onb-plate">
          <div className="onb-card-head">
            <p className="onb-count">{strings.card.stepOf(state.step, TOTAL_STEPS)}</p>
            <button type="button" className="onb-icon-btn" aria-label={strings.card.pause} onClick={pause}><CloseIcon /></button>
          </div>
          <h2 id="onb-card-title" ref={headingRef} tabIndex={-1}>{def.title}</h2>
          <p id="onb-card-body">{def.body}</p>
          {verified ? <p className="onb-done"><CheckIcon /><span>{strings.card.done}: {def.done}</span></p> : null}
          {hint.text ? (
            <p className="onb-hint" role="status">
              {hint.text}
              {hint.recover ? <> <button type="button" className="onb-text-btn" onClick={() => onboarding.navigate?.(routeForStep(state.step, state.projectId))}>{strings.card.takeMeThere}</button></> : null}
            </p>
          ) : null}
          <div className="onb-progress-tile">
            <progress className="onb-progress" value={state.step} max={TOTAL_STEPS} aria-label={strings.card.stepOf(state.step, TOTAL_STEPS)} />
          </div>
          <div className="onb-card-buttons">
            {state.step > 1 ? <button type="button" className="onb-btn" onClick={() => onboarding.back()}>{strings.card.back}</button> : null}
            {canNext ? <button type="button" className="onb-btn onb-btn-primary" onClick={advance}>{strings.card.next}</button> : null}
          </div>
          <div className="onb-card-links">
            {state.step > 1 ? <button type="button" className="onb-text-btn" onClick={() => onboarding.skipStep()}>{strings.card.skipStep}</button> : null}
            <button type="button" className="onb-text-btn" onClick={() => { onboarding.skipTutorial(); focusHelpButton(); }}>{strings.card.skipTutorial}</button>
          </div>
        </div>
      </section>
    </>
  );
}
