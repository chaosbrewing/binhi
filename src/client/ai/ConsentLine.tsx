import { AI_CONSENT } from "../../core/ai/notice.js";

/**
 * The line shown next to "Draft with AI": says where the sentence goes and what is kept (AI_CONSENT in
 * src/core/ai/notice.ts, founder-approved 2026-12-07, counsel review still pending). Rendered only when the
 * server says AI drafting is on.
 */
export function ConsentLine({ id }: { id: string }) {
  return (
    <p id={id} className="small ai-consent-line">
      {AI_CONSENT}
    </p>
  );
}
