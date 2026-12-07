import { useEffect, useRef, useState } from "react";
import { boxOf, sameBox, type Box, type Located } from "./targets.js";

export interface TargetState {
  box: Box | null;
  /** The target's own corner radius, so the ring follows its shape. */
  radius: number;
  /** Nothing was found two seconds after the step began. */
  missing: boolean;
  /** The target exists but is collapsed (sidebar), so the ring points at what opens it. */
  closed: boolean;
}

const NONE: TargetState = { box: null, radius: 0, missing: false, closed: false };

/**
 * Follows a part of the screen. Measures once per animation frame at most, and
 * only when something that can move it changed: a window resize, a scroll, a
 * layout or class change elsewhere in the page, or the target itself resizing.
 * Changes inside the tutorial's own surfaces are ignored so it cannot trigger itself.
 */
export function useTarget(locate: () => Located, key: string): TargetState {
  const locateRef = useRef(locate);
  locateRef.current = locate;
  const [state, setState] = useState<TargetState>(NONE);

  useEffect(() => {
    let alive = true;
    let raf = 0;
    let observed: Element | null = null;
    let ro: ResizeObserver | null = null;
    const startedAt = performance.now();

    const measure = () => {
      raf = 0;
      if (!alive) return;
      const located = locateRef.current();
      if (located.el !== observed) {
        ro?.disconnect();
        ro = null;
        observed = located.el;
        if (observed && typeof ResizeObserver !== "undefined") {
          ro = new ResizeObserver(schedule);
          ro.observe(observed);
        }
      }
      const box = located.el ? boxOf(located.el) : null;
      const radius = located.el ? parseFloat(getComputedStyle(located.el).borderTopLeftRadius) || 0 : 0;
      const missing = !box && performance.now() - startedAt > 2000;
      const closed = located.closed === true;
      setState((prev) => (sameBox(prev.box, box) && prev.radius === radius && prev.missing === missing && prev.closed === closed ? prev : { box, radius, missing, closed }));
    };
    function schedule() {
      if (alive && !raf) raf = requestAnimationFrame(measure);
    }

    const mo = new MutationObserver((records) => {
      const foreign = records.some((r) => {
        const node = r.target instanceof Element ? r.target : r.target.parentElement;
        return !node?.closest(".binhi-onboarding");
      });
      if (foreign) schedule();
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style", "hidden", "aria-expanded", "aria-pressed", "aria-current"] });
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    // A slow safety net for layout changes no observer reports (fonts loading, images).
    const timer = window.setInterval(schedule, 400);
    schedule();

    return () => {
      alive = false;
      if (raf) cancelAnimationFrame(raf);
      mo.disconnect();
      ro?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.clearInterval(timer);
    };
  }, [key]);

  return state;
}
