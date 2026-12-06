import { useLayoutEffect } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.js";
import { onboarding } from "./controller.js";
import { OnboardingEngine } from "./OnboardingEngine.js";
import { isStudioRoute } from "./routes.js";

/**
 * Web only: mounts the tutorial for a signed-in person on a studio route, and for nobody else.
 *
 * - Signed out (sign-in, sign-up, after Sign out): nothing is mounted, and the controller is
 *   detached in a layout effect, so no progress stays in memory and the next account cannot inherit it.
 * - Another route (the Website Builder, an unknown address): nothing is mounted. Progress is on disk
 *   under the account's own id; coming back to a studio route offers Resume.
 * - A different account: `key` remounts the engine, so nothing of the earlier account's session
 *   (step baselines, hosts) carries over; the engine loads that account's own stored progress.
 *
 * BINHI Desktop mounts the engine directly (it has one local profile and no sign-in screens).
 */
export function StudioOnboarding() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const userId = user?.id ?? null;

  useLayoutEffect(() => {
    if (userId === null) onboarding.attachUser(null);
  }, [userId]);

  if (userId === null || !isStudioRoute(pathname)) return null;
  return <OnboardingEngine key={userId} />;
}
