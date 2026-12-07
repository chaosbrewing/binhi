/**
 * BINHI-ONBOARD-001 (web): where the tutorial may appear.
 *
 * The routes of the creative studio, which are the ones drawn inside the studio
 * shell (and Settings), where the Help button is. Not the sign-in screens, not
 * the Website Builder (its dashboard and its editor), and not anything else.
 */
const STUDIO_ROUTE = /^\/(?:(?:projects|recent|library|templates|brand-kits|account)\/?|studio\/(?:photo|compress|design|convert|forms|pdf)(?:\/[^/]+)?\/?)?$/;

export function isStudioRoute(pathname: string): boolean {
  return STUDIO_ROUTE.test(pathname);
}
