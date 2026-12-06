/**
 * The terms version whose legal text the founder has approved after a qualified review (D-W6), or null.
 *
 * Startup refuses BINHI_LEGAL_PUBLISHED=true unless this equals BINHI_TERMS_VERSION (src/server/config.ts), so the
 * legal pages can only go live through a commit that changes this line after that approval. While it is null the
 * draft text in src/client/legal/ is never shown to anyone. tests/unit/legal-text.test.ts fails if this is set while
 * any of the five texts still contains a bracketed placeholder such as [COMPANY LEGAL NAME].
 *
 * Do not change this value without the founder's written approval of the reviewed text.
 */
export const LEGAL_APPROVED_VERSION: string | null = null;
