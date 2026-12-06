import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlanUsage } from "../../src/client/dashboard/PlanUsage.js";
import { PLANS, PLAN_LABELS, type PlanId } from "../../src/core/plans.js";

type Data = { plan: PlanId; limits: (typeof PLANS)[PlanId]; usage: { sites: number; projects: number } };
const render = (data: Data | null, error: string | null = null) => renderToStaticMarkup(createElement(PlanUsage, { data, error, onRetry: () => undefined }));
const free: Data = { plan: "free", limits: PLANS.free, usage: { sites: 2, projects: 1 } };

describe("Plan and usage section", () => {
  it("has a labelled section with a heading and a description list", () => {
    const html = render(free);
    expect(html).toContain('<section aria-labelledby="plan-usage-heading">');
    expect(html).toContain('<h2 id="plan-usage-heading">Plan and usage</h2>');
    expect(html).toMatch(/<dl\b[^>]*>[\s\S]*<dt>Plan<\/dt><dd>Free<\/dd>/);
    expect(html).toContain("<dt>Websites</dt><dd>2 of 3</dd>");
    expect(html).toContain("<dt>Projects</dt><dd>1 of 50</dd>");
    expect(html).toContain("<dt>Media for each website</dt><dd>Up to 50 MB and 500 files</dd>");
  });

  it("takes every number from the server's answer, not from the page", () => {
    const html = render({ plan: "pro", limits: { ...PLANS.pro, maxSites: 7, maxProjects: 9, maxMediaBytesPerSite: 12 * 1024 * 1024, maxMediaFilesPerSite: 33 }, usage: { sites: 4, projects: 0 } });
    expect(html).toContain("<dd>4 of 7</dd>");
    expect(html).toContain("<dd>0 of 9</dd>");
    expect(html).toContain("Up to 12 MB and 33 files");
  });

  it("shows the grandfathered plan as Current plan and says what that means", () => {
    const html = render({ plan: "legacy", limits: PLANS.legacy, usage: { sites: 5, projects: 8 } });
    expect(PLAN_LABELS.legacy).toBe("Current plan");
    expect(html).toContain("<dt>Plan</dt><dd>Current plan</dd>");
    expect(html).not.toContain("Legacy");
    expect(html).toContain("keeps the limits it had before plans were introduced");
  });

  it("says that limits only stop new items and that nothing existing is removed or hidden", () => {
    const html = render(free);
    expect(html).toContain("Limits only stop you from creating new items.");
    expect(html).toContain("stays open, editable and exportable");
    expect(html).toContain("not final and may change");
  });

  it("explains being over a limit without removing anything", () => {
    const html = render({ plan: "free", limits: PLANS.free, usage: { sites: 10, projects: 3 } });
    expect(html).toContain("10 of 3");
    expect(html).toContain("more websites than this plan allows");
    expect(html).not.toContain("more projects than this plan allows");
    const both = render({ plan: "free", limits: PLANS.free, usage: { sites: 10, projects: 70 } });
    expect(both).toContain("more websites and projects than this plan allows");
  });

  it("has no price, no purchase or upgrade control and no em dash, in any plan or state", () => {
    const states = (Object.keys(PLANS) as PlanId[]).map((plan) => render({ plan, limits: PLANS[plan], usage: { sites: 99, projects: 999 } }));
    states.push(render(null), render(null, "Could not load your plan."));
    for (const html of states) {
      expect(html).not.toMatch(/\$|€|£|price|per month|\/mo\b|upgrade|subscribe|buy|purchase|checkout|trial/i);
      expect(html).not.toContain("—");
      expect(html).not.toMatch(/<a\b/);
    }
    expect(render(free)).not.toContain("<button");
  });

  it("shows a status while loading, and an alert with a retry button on failure", () => {
    expect(render(null)).toContain('role="status"');
    const failed = render(null, "Could not load your plan.");
    expect(failed).toContain('<p class="form-error" role="alert">Could not load your plan.</p>');
    expect(failed).toContain(">Try again</button>");
  });
});
