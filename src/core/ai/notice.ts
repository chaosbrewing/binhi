/** Shown with every drafted design (BINHI-AI-001). Kept apart so the page can use it without the drafting rules. */
/**
 * The consent line beside "Draft with AI" and on the AI page (web). Wording approved by the founder on 2026-12-07
 * (launch blocker a). Each claim was checked against the code (the sentence is sent with store: false and never
 * stored or logged; the draft becomes a project) and OpenAI's API data controls page (no training by default,
 * 30-day abuse-monitoring retention). A qualified person must still review it before AI is turned on in production.
 */
export const AI_CONSENT =
  "Draft with AI sends your description to OpenAI through BINHI's server. BINHI doesn't keep your description, and the draft is saved as a new project in your account. OpenAI may keep the request for up to 30 days to check for abuse and doesn't use it to train its models. Don't include passwords or other people's personal details. Check every fact, name, date and price in the draft.";

/** Shown on a design made by AI, under the result. */
export const DRAFT_NOTICE = "Drafted by AI. Check every fact, name, date and price.";
