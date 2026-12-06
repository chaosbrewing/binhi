/**
 * BINHI-ONBOARD-001: finding the part of the screen each step points at.
 *
 * These read the page; they never change it. Each locator names the element by
 * the same role and accessible name a person (or a screen reader) would use, and
 * the onboarding test suite asserts those names still exist, so a renamed
 * button fails a test instead of silently breaking a step.
 */
import { inTutorialEditor } from "./steps.js";

export interface Located {
  el: Element | null;
  /** The part of the screen is there but collapsed; the step says how to open it. */
  closed?: boolean;
}

export function isVisible(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== "hidden" && cs.display !== "none";
}

function firstVisible(selector: string, match?: (el: HTMLElement) => boolean): HTMLElement | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
    if (isVisible(el) && (!match || match(el))) return el;
  }
  return null;
}

const text = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();

/** The sidebar navigation, or the control that opens it when it is collapsed or in the narrow-window drawer. */
function sidebar(linkLabel?: string): Located {
  const nav = firstVisible('nav[aria-label="Primary navigation"]');
  if (nav) {
    if (!linkLabel) return { el: nav };
    const link = firstVisible('nav[aria-label="Primary navigation"] a', (a) => text(a).startsWith(linkLabel));
    if (link) return { el: link };
  }
  const opener = firstVisible('button[aria-label="Expand sidebar"]') ?? firstVisible('button[aria-label="Open navigation menu"]');
  return { el: opener, closed: true };
}

export function locateTarget(step: number, route: string, projectId: string | null, hasSelection: boolean): Located {
  switch (step) {
    case 1:
      return sidebar();
    case 2: {
      if (route === "/studio/design") {
        const preset = firstVisible("button.preset-card", (b) => /^Instagram post/.test(text(b))) ?? firstVisible("button.preset-card");
        if (preset) return { el: preset };
      }
      return sidebar("Design Studio");
    }
    case 3:
      return { el: firstVisible(".design-topbar-actions") };
    case 4:
      return { el: firstVisible(hasSelection ? 'aside[aria-label="Properties"]' : 'aside[aria-label="Layers"]') };
    case 5:
      return { el: firstVisible(".design-save") };
    case 6: {
      if (inTutorialEditor(route, projectId)) return { el: firstVisible(".design-topbar a.btn-ghost") };
      if (projectId) {
        const open = firstVisible(`a[href="/studio/design/${projectId}"]`);
        if (open) return { el: open };
      }
      return sidebar("Projects");
    }
    case 7: {
      const heading = Array.from(document.querySelectorAll<HTMLElement>('aside[aria-label="Properties"] h3')).find((h) => text(h) === "Export");
      const section = heading?.closest(".photo-panel-section") ?? null;
      return { el: isVisible(section) ? section : null };
    }
    default:
      return { el: null };
  }
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function boxOf(el: Element): Box {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

export function sameBox(a: Box | null, b: Box | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;
}

export function overlapArea(a: Box, b: Box): number {
  const w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

export interface Placement {
  left: number;
  top: number;
}

const GAP = 16;

/**
 * Chooses where the card goes. It avoids the highlighted target, the artboard
 * and the focused element (WCAG 2.2 Focus Not Obscured), preferring the side of
 * the target with free space. Pure, so the rules are unit-tested.
 */
export function choosePlacement(card: { width: number; height: number }, viewport: { width: number; height: number }, target: Box | null, avoid: Box[]): Placement {
  const clamp = (p: Placement): Placement => ({
    left: Math.max(GAP, Math.min(viewport.width - card.width - GAP, p.left)),
    top: Math.max(GAP, Math.min(viewport.height - card.height - GAP, p.top)),
  });
  const candidates: Placement[] = [];
  if (target) {
    const cx = target.left + target.width / 2 - card.width / 2;
    const cy = target.top + target.height / 2 - card.height / 2;
    candidates.push(
      { left: target.left + target.width + GAP, top: target.top },
      { left: cx, top: target.top + target.height + GAP },
      { left: target.left - card.width - GAP, top: cy },
      { left: cx, top: target.top - card.height - GAP },
    );
  }
  candidates.push(
    { left: viewport.width - card.width - GAP, top: viewport.height - card.height - GAP },
    { left: GAP, top: viewport.height - card.height - GAP },
    { left: viewport.width - card.width - GAP, top: GAP },
    { left: GAP, top: GAP },
  );
  let best = clamp(candidates[0]!);
  let bestScore = Infinity;
  candidates.forEach((c, i) => {
    const p = clamp(c);
    const box: Box = { left: p.left, top: p.top, width: card.width, height: card.height };
    let score = i * 4;
    if (target) score += overlapArea(box, target) * 20;
    for (const a of avoid) score += overlapArea(box, a) * 3;
    if (score < bestScore) {
      bestScore = score;
      best = p;
    }
  });
  return best;
}
