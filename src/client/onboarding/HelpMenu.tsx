import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { onboarding } from "./controller.js";
import { describeStatus } from "./state.js";
import { strings } from "./strings.js";

/**
 * The Help button in the top bar (the same place on every page, WCAG 2.2 3.2.6)
 * and its popover: replay or resume the tutorial, the tutorial's status, the
 * reduce-transparency switch and the keyboard shortcuts. Renders nothing when
 * the tutorial is unavailable (nobody signed in, disabled, or stopped after an error).
 * A disclosure, not a trap: Escape closes it and focus returns to the button.
 */
export function HelpMenu() {
  const snap = useSyncExternalStore(onboarding.subscribe, onboarding.getSnapshot);
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<{ right: number; top: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();

  const close = (restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const r = buttonRef.current?.getBoundingClientRect();
    if (r) setAnchor({ right: Math.max(8, window.innerWidth - r.right), top: r.bottom + 8 });
    popoverRef.current?.querySelector<HTMLElement>("button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close(true);
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const items = Array.from(popoverRef.current?.querySelectorAll<HTMLElement>("button, input") ?? []);
        const i = items.indexOf(document.activeElement as HTMLElement);
        if (items.length) {
          // The key belongs to the menu: page shortcuts behind it (the design editor nudges the selected layer) must not see it.
          e.preventDefault();
          e.stopPropagation();
          items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]!.focus();
        }
      }
    };
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!popoverRef.current?.contains(t) && !buttonRef.current?.contains(t)) close(false);
    };
    const onFocusOut = (e: FocusEvent) => {
      const next = e.relatedTarget as Node | null;
      if (next && !popoverRef.current?.contains(next) && !buttonRef.current?.contains(next)) close(false);
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointer, true);
    popoverRef.current?.addEventListener("focusout", onFocusOut);
    const node = popoverRef.current;
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointer, true);
      node?.removeEventListener("focusout", onFocusOut);
    };
  }, [open]);

  if (!snap.enabled) return null;
  const { state } = snap;
  const s = strings.help;

  // Starting or resuming moves focus to the tutorial card, so Help does not take it back.
  const run = (action: () => void) => {
    action();
    close(false);
  };

  return (
    <>
      <button id="onb-help-button" ref={buttonRef} type="button" className="btn btn-ghost onb-help-btn" aria-expanded={open} aria-controls={open ? popoverId : undefined} onClick={() => setOpen((o) => !o)}>
        {s.button}
      </button>
      {open && anchor
        ? createPortal(
            <div className="binhi-onboarding" data-solid={snap.prefs.reduceTransparency ? "true" : undefined}>
              <div ref={popoverRef} id={popoverId} className="onb-popover onb-shell" role="dialog" aria-modal="false" aria-label={s.heading} style={{ right: anchor.right, top: anchor.top }}>
                <div className="onb-plate">
                  <h2>{s.heading}</h2>
                  <p><strong>{s.statusLabel}:</strong> <span data-onb="status">{describeStatus(state)}</span></p>
                  {state.status === "IN_PROGRESS" ? (
                    <>
                      {snap.paused ? <button type="button" className="onb-menu-item" onClick={() => run(() => onboarding.resume())}>{s.resume}</button> : null}
                      <button type="button" className="onb-menu-item" onClick={() => run(() => onboarding.restart())}>{s.restart}</button>
                    </>
                  ) : state.status === "NOT_STARTED" ? (
                    <button type="button" className="onb-menu-item" onClick={() => run(() => onboarding.restart())}>{s.start}</button>
                  ) : (
                    <button type="button" className="onb-menu-item" onClick={() => run(() => onboarding.restart())}>{s.replay}</button>
                  )}
                  <label className="onb-switch">
                    <input type="checkbox" role="switch" checked={snap.prefs.reduceTransparency} onChange={(e) => onboarding.setReduceTransparency(e.target.checked)} />
                    <span>{s.reduceTransparency}</span>
                  </label>
                  <h3>{s.shortcutsHeading}</h3>
                  <ul className="onb-shortcuts">
                    {s.shortcuts.map(([keys, what]) => (
                      <li key={keys}><kbd>{keys}</kbd><span>{what}</span></li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
