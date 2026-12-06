/**
 * Complaints: the unreviewed draft text from docs/legal/DRAFT-reports-and-complaints.md, the second half: the same title, notice and version lines, then section 2 (complaints). Section 3 is marked "not public" in the draft and section 4 lists what the app needs, so neither is shown, copied as data and not edited.
 * Server only: it is sent by GET /api/legal/:slug and never bundled into the client (tests/unit/legal-text.test.ts checks
 * that no file under src/client or src/core contains it).
 * Placeholders in square brackets are kept as they are. It is shown only while BINHI_LEGAL_PUBLISHED is true, which
 * startup allows only once LEGAL_APPROVED_VERSION (src/server/legal-approved.ts) equals BINHI_TERMS_VERSION.
 * tests/unit/legal-text.test.ts checks that this text still equals the draft.
 */
export const COMPLAINTS = {
  slug: "complaints",
  title: "Complaints",
  source: "docs/legal/DRAFT-reports-and-complaints.md",
  markdown: "# BINHI reports and complaints (DRAFT)\n\n**DRAFT. Not legal advice. Not reviewed by a lawyer. Not published.** Written 2026-12-06 by an AI assistant. It fills two gaps that the first four drafts left: a way to report content on a published website, and a way to complain. The structure was prompted by an independent legal pack (v0.2, received 2026-12-06, itself an unapproved draft); none of its wording is copied. Everything in [square brackets] is open.\n\nVersion: DRAFT-0.1\n\n## 2. Complaints about BINHI\n\nWrite to [COMPLAINTS ADDRESS]. Say what happened, which account or payment it concerns, and what you would like us to do. Do not send passwords.\n\n- We confirm we have it within [2] business days and give an update within [10] business days. [PROPOSED: only promise what the person answering the inbox can keep.]\n- We look into it fairly, tell you what we decided and why, and what we will do about it.\n- If you are not happy, ask for a second look by someone who did not make the first decision.\n- Security and safety complaints are passed on at once.\n- We do not punish people for complaining in good faith.\n- You can go to [REGULATORS AND TRIBUNALS FOR YOUR COUNTRY] at any time without using our process first.\n",
} as const;
