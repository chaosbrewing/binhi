import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, type LegalSettings, type User } from "../api.js";
import { clearPrefs } from "../templates/prefs.js";

interface AuthState {
  user: User | null;
  loading: boolean;
  signupEnabled: boolean;
  /** Plan limits are enforced on this deployment. False while BINHI_PLANS_ENFORCED is off (the shipped default), so the page shows no plan section. */
  plansEnforced: boolean;
  /** The signed-in account must accept the current terms before the studio (Task 7). Always false while legal is off. */
  termsRequired: boolean;
  /** The legal settings while the legal pages are published; null otherwise (no page, link or checkbox is shown). */
  legal: LegalSettings | null;
  setTermsRequired: (required: boolean) => void;
  refresh: () => Promise<void>;
  setUser: (u: User | null) => void;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [signupEnabled, setSignupEnabled] = useState(true);
  const [plansEnforced, setPlansEnforced] = useState(false);
  const [termsRequired, setTermsRequired] = useState(false);
  const [legal, setLegal] = useState<LegalSettings | null>(null);
  const refresh = useCallback(async () => {
    try {
      const r = await api.me();
      setUser(r.user);
      setSignupEnabled(r.signupEnabled);
      setPlansEnforced(r.plansEnforced === true);
      setTermsRequired(r.termsRequired === true);
      setLegal(r.legal ?? null);
    } catch {
      setUser(null);
      setTermsRequired(false);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const logout = useCallback(async () => {
    const id = user?.id;
    await api.logout();
    if (id) clearPrefs(id);
    setUser(null);
    setTermsRequired(false);
  }, [user]);
  const value = useMemo(() => ({ user, loading, signupEnabled, plansEnforced, termsRequired, legal, setTermsRequired, refresh, setUser, logout }), [user, loading, signupEnabled, plansEnforced, termsRequired, legal, refresh, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
