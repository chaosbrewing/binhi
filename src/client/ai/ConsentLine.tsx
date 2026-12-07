import { DRAFT_NOTICE } from "../../core/ai/notice.js";

/**
 * The line shown next to "Draft with AI" (Task 5). Its wording is only the
 * product text already shipped with the desktop alpha (src/core/ai/notice.ts).
 * No legal draft text is used here: the AI notice in docs/legal is unreviewed.
 * Rendered only when the server says AI drafting is on.
 */
export function ConsentLine({ id }: { id: string }) {
  return (
    <p id={id} className="small ai-consent-line">
      {DRAFT_NOTICE}
    </p>
  );
}
