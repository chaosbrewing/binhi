import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import { strings } from "./strings.js";

/** The restrained sprout mark (a Binhi study glyph): used once on Welcome and once on Completion, static under reduced motion. */
export function Sprout() {
  return (
    <svg className="onb-mark" viewBox="0 0 40 40" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 35V19" />
      <path d="M20 19c0-6-4-10-11-10 0 6 4 10 11 10Z" />
      <path d="M20 22c0-5 3.5-8.5 10-8.5 0 5-3.5 8.5-10 8.5Z" />
    </svg>
  );
}

export function CheckIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 9.5l3.5 3.5 7.5-8" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
    </svg>
  );
}

const FOCUSABLE = "button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

/**
 * Modal behaviour for Welcome and Completion: focus on the element marked
 * data-autofocus, Tab kept inside, Escape runs `onEscape`, and focus returns to
 * where it was when the dialog closes.
 */
function useDialogBehavior(ref: RefObject<HTMLElement | null>, onEscape: () => void) {
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const root = ref.current;
    root?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        escape.current();
        return;
      }
      if (e.key !== "Tab" || !root) return;
      const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      previous?.focus?.();
    };
  }, [ref]);
}

function Dialog({ headline, supporting, onEscape, children, note }: { headline: string; supporting: string; onEscape: () => void; children: ReactNode; note?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const headingId = useId();
  const describedId = useId();
  useDialogBehavior(ref, onEscape);
  return (
    <div className="onb-dialog-layer">
      <div ref={ref} className="onb-dialog onb-shell" role="dialog" aria-modal="true" aria-labelledby={headingId} aria-describedby={describedId} tabIndex={-1}>
        <div className="onb-plate">
          <Sprout />
          <h2 id={headingId}>{headline}</h2>
          <p id={describedId}>{supporting}</p>
          <div className="onb-actions">{children}</div>
          {note ? <p className="onb-note">{note}</p> : null}
        </div>
      </div>
    </div>
  );
}

/** Step 0. Escape is Skip for Now. */
export function WelcomePanel({ onStart, onSkip }: { onStart: () => void; onSkip: () => void }) {
  const s = strings.welcome;
  return (
    <Dialog headline={s.headline} supporting={s.supporting} onEscape={onSkip} note={s.note}>
      <button type="button" className="onb-btn onb-btn-primary" data-autofocus onClick={onStart}>{s.start}</button>
      <button type="button" className="onb-btn" onClick={onSkip}>{s.skip}</button>
    </Dialog>
  );
}

/** Shown once, after step 7 is verified. Escape is Continue Creating. */
export function CompletionPanel({ onContinue, onExplore }: { onContinue: () => void; onExplore: () => void }) {
  const s = strings.completion;
  return (
    <Dialog headline={s.headline} supporting={s.supporting} onEscape={onContinue}>
      <button type="button" className="onb-btn onb-btn-primary" data-autofocus onClick={onContinue}>{s.primary}</button>
      <button type="button" className="onb-btn" onClick={onExplore}>{s.secondary}</button>
    </Dialog>
  );
}

/** One-time, non-modal prompt on Today when the app starts with a tutorial in progress. Not auto-focused. */
export function ResumePrompt({ step, onResume, onStartOver, onNotNow }: { step: number; onResume: () => void; onStartOver: () => void; onNotNow: () => void }) {
  const s = strings.resume;
  return (
    <div className="onb-resume onb-shell" role="group" aria-label="Resume tutorial" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onNotNow(); } }}>
      <div className="onb-plate">
        <p>{s.prompt(step)}</p>
        <div className="onb-card-buttons">
          <button type="button" className="onb-btn onb-btn-primary" onClick={onResume}>{s.resume}</button>
          <button type="button" className="onb-btn" onClick={onStartOver}>{s.startOver}</button>
          <button type="button" className="onb-text-btn" onClick={onNotNow}>{s.notNow}</button>
        </div>
      </div>
    </div>
  );
}

/** A 2px ring around the target, 6px outside its box. Decorative: the target keeps its own accessible name. No scrim. */
export function SpotlightRing({ box, radius }: { box: { left: number; top: number; width: number; height: number } | null; radius: number }) {
  if (!box) return null;
  const pad = 6;
  return <div className="onb-ring" data-onb="ring" aria-hidden="true" style={{ left: box.left - pad, top: box.top - pad, width: box.width + pad * 2, height: box.height + pad * 2, borderRadius: radius + pad }} />;
}
