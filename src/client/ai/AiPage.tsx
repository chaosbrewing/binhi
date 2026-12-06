import { useEffect } from "react";
import { Link, Navigate } from "react-router-dom";
import { PLAN_LABELS } from "../../core/plans.js";
import { DRAFT_NOTICE } from "../../core/ai/notice.js";
import { StudioShell } from "../studio/StudioShell.js";
import { useAiStatus } from "./aiClient.js";

/**
 * Web AI drafting page (Task 5): the plan and the drafts left today. There is no key
 * field: on the web, BINHI's server holds the key. The only notice text is the
 * desktop's shipped product text. Reachable only while the server says AI is on.
 */
export function AiPage() {
  const { status, refresh } = useAiStatus();
  useEffect(() => {
    refresh();
  }, [refresh]);
  if (status && !status.enabled) return <Navigate to="/" replace />;
  const left = status ? Math.max(0, status.limit - status.used) : null;

  return (
    <StudioShell>
      <main className="studio-main ai-page">
        <div className="page-head">
          <div>
            <span className="studio-eyebrow">Your account</span>
            <h1>AI drafting</h1>
          </div>
        </div>
        {!status ? (
          <p className="muted" role="status">Loading AI drafting.</p>
        ) : (
          <>
            <dl className="kv ai-page-usage">
              <dt>Plan</dt>
              <dd>{PLAN_LABELS[status.plan]}</dd>
              <dt>Drafts left today (UTC)</dt>
              <dd className="ai-drafts-left">{left} of {status.limit}</dd>
            </dl>
            <p className="ai-page-notice">{DRAFT_NOTICE}</p>
            <p>
              <Link to="/" className="btn btn-primary">Draft from Today</Link>
            </p>
          </>
        )}
      </main>
    </StudioShell>
  );
}
