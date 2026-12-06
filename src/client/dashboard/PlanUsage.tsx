import { PLAN_LABELS, type PlanId, type PlanLimits } from "../../core/plans.js";

export interface PlanUsageData {
  plan: PlanId;
  limits: PlanLimits;
  usage: { sites: number; projects: number };
}

const MB = 1024 * 1024;

/**
 * The "Plan and usage" section of the account page. Plain text from what the server reports: the plan's
 * name and what the account holds against each limit. No prices and no purchase controls, because
 * plans are not on sale and the names and numbers are not final.
 */
export function PlanUsage({ data, error, onRetry }: { data: PlanUsageData | null; error: string | null; onRetry: () => void }) {
  return (
    <section aria-labelledby="plan-usage-heading">
      <h2 id="plan-usage-heading">Plan and usage</h2>
      {error ? (
        <div>
          <p className="form-error" role="alert">{error}</p>
          <button type="button" className="btn" onClick={onRetry}>Try again</button>
        </div>
      ) : !data ? (
        <p className="muted" role="status">Loading plan and usage.</p>
      ) : (
        <PlanDetails data={data} />
      )}
    </section>
  );
}

function PlanDetails({ data }: { data: PlanUsageData }) {
  const { plan, limits, usage } = data;
  const overSites = usage.sites > limits.maxSites;
  const overProjects = usage.projects > limits.maxProjects;
  return (
    <>
      <dl className="kv">
        <dt>Plan</dt><dd>{PLAN_LABELS[plan]}</dd>
        <dt>Websites</dt><dd>{usage.sites} of {limits.maxSites}</dd>
        <dt>Projects</dt><dd>{usage.projects} of {limits.maxProjects}</dd>
        <dt>Media for each website</dt><dd>Up to {Math.round(limits.maxMediaBytesPerSite / MB)} MB and {limits.maxMediaFilesPerSite} files</dd>
      </dl>
      {(overSites || overProjects) && (
        <p>
          You have more {overSites && overProjects ? "websites and projects" : overSites ? "websites" : "projects"} than this plan allows,
          so you cannot create new ones until you are back under the limit. Nothing has been removed.
        </p>
      )}
      <p className="muted">
        Limits only stop you from creating new items. Everything you have already made stays open, editable and exportable.
        {plan === "legacy" && " Your account keeps the limits it had before plans were introduced."}
        {" "}Plan names and limits are not final and may change.
      </p>
    </>
  );
}
