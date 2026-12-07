import { TERMS } from "./terms.js";
import { PRIVACY } from "./privacy.js";
import { REFUNDS } from "./refunds.js";
import { REPORTS } from "./reports.js";
import { COMPLAINTS } from "./complaints.js";

export interface LegalText {
  readonly slug: string;
  readonly title: string;
  readonly source: string;
  readonly markdown: string;
}

/**
 * The five legal texts by address (Task 7 fix 1). Server only: GET /api/legal/:slug sends one while BINHI_LEGAL_PUBLISHED
 * is true and answers 404 otherwise, so the unreviewed drafts never reach the client while unpublished.
 */
export const LEGAL_TEXTS: ReadonlyMap<string, LegalText> = new Map<string, LegalText>([TERMS, PRIVACY, REFUNDS, REPORTS, COMPLAINTS].map((t) => [t.slug, t]));
