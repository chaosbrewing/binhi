import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { api, ApiError } from "../api.js";
import { useAuth } from "../auth/AuthContext.js";
import { Logo } from "../components/Logo.js";
import "./legal.css";

/** Where to go after accepting: the page the person was sent here from, if it is a path inside the app. */
function useReturnTarget(): string {
  const from = (useLocation().state as { from?: string } | null)?.from;
  return from && from.startsWith("/") && !from.startsWith("//") && from !== "/terms/accept" ? from : "/";
}

/**
 * /terms/accept: the accept-now page (Task 7). A signed-in account whose terms are required is sent here before the
 * studio, which covers Google and Apple sign-ins and accounts made before the terms existed. Accepting only records the
 * version; it never starts a payment or a subscription. The account page stays open without accepting, so a person who
 * does not agree can still export their data or delete the account.
 */
export function AcceptTerms() {
  const { user, loading, legal, termsRequired, setTermsRequired, logout } = useAuth();
  const nav = useNavigate();
  const target = useReturnTarget();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // The heading exists only once loading is over, so focus is moved when the page first shows, not on the first render.
  const showing = !loading && !!user && !!legal && termsRequired;
  useEffect(() => { if (showing) heading.current?.focus(); }, [showing]);

  if (loading) return <div className="page-loading" role="status">Loading…</div>;
  if (!user) return <Navigate to="/signin" state={{ from: "/terms/accept" }} replace />;
  if (!legal || !termsRequired) return <Navigate to={target} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!agreed) {
      setError("Tick the box to agree to the terms before continuing.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.acceptTerms(legal.termsVersion);
      setTermsRequired(false);
      nav(target, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save your answer. Try again.");
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <div className="auth-card terms-accept">
        <Logo full />
        <h1 ref={heading} tabIndex={-1}>Accept the terms to continue</h1>
        <p className="muted">Before you continue to BINHI, read the Terms of Service and the Privacy Policy, then tick the box below.</p>
        <p>
          <Link to="/terms" target="_blank" rel="noopener">Terms of Service</Link>{" "}and{" "}
          <Link to="/privacy" target="_blank" rel="noopener">Privacy Policy</Link>. Each opens in a new tab.
        </p>
        <form onSubmit={submit} className="auth-form" noValidate>
          <label className="check-line">
            <input type="checkbox" checked={agreed} onChange={(e) => { setAgreed(e.target.checked); setError(null); }} />
            <span>I agree to the BINHI Terms of Service.</span>
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Accept and continue"}</button>
        </form>
        <p className="auth-alt">
          If you do not want to accept, you can still <Link to="/account">export your data or delete your account</Link>, or{" "}
          <button type="button" className="btn-link" onClick={() => void logout().then(() => nav("/signin", { replace: true }))}>sign out</button>.
        </p>
      </div>
    </main>
  );
}
