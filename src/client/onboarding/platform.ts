/**
 * BINHI-ONBOARD-001: which build the tutorial is running in.
 *
 * Same test as `isDesktopApp` in the desktop's LocalProfileGate (the desktop's
 * preload script sets `window.binhiDesktop.isDesktop`). It lives here so the
 * tutorial does not depend on a desktop-only module: the web app has none.
 */
export const isDesktopBuild = typeof window !== "undefined" && (window as { binhiDesktop?: { isDesktop?: boolean } }).binhiDesktop?.isDesktop === true;
