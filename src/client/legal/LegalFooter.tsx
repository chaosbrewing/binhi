import type { ReactNode } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.js";
import "./legal.css";

export type LegalSlug = "terms" | "privacy" | "refunds" | "reports" | "complaints";

/** The five pages, in footer order, with their titles. The text itself is on the server only (GET /api/legal/:slug). */
export const LEGAL_ORDER: readonly LegalSlug[] = ["terms", "privacy", "refunds", "reports", "complaints"];
export const LEGAL_TITLES: Record<LegalSlug, string> = {
  terms: "Terms of Service",
  privacy: "Privacy Policy",
  refunds: "Refund and Cancellation Policy",
  reports: "Reports",
  complaints: "Complaints",
};

/** Full-screen editors have no room for a footer. */
const NO_FOOTER = [/^\/studio\/(photo|compress|design)\//, /^\/studio\/(photo|compress)$/, /^\/sites\/[^/]+\/edit/];

/** The five links, shown only while the legal pages are published. */
export function LegalFooter() {
  const { legal } = useAuth();
  const { pathname } = useLocation();
  if (!legal || NO_FOOTER.some((r) => r.test(pathname))) return null;
  return (
    <footer className="legal-footer">
      <nav aria-label="Legal">
        <ul>
          {LEGAL_ORDER.map((slug) => (
            <li key={slug}><Link to={`/${slug}`}>{LEGAL_TITLES[slug]}</Link></li>
          ))}
        </ul>
      </nav>
    </footer>
  );
}

/**
 * Wraps the lazy legal page in main.tsx: while the legal pages are not published (the server's `legal` answer is null)
 * the person is sent to the start page before the page code is loaded or any text is asked for.
 */
export function LegalGate({ children }: { children: ReactNode }) {
  const { loading, legal } = useAuth();
  if (loading) return <div className="page-loading" role="status">Loading…</div>;
  if (!legal) return <Navigate to="/" replace />;
  return <>{children}</>;
}
