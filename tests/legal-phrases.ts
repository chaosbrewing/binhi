/**
 * Distinctive phrases from the unreviewed legal drafts in docs/legal/, read at test time so no draft text is copied
 * into the tests. Used to prove the drafts are absent from the client source and from the built client (Task 7 fix 1).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

export const DRAFT_FILES = ["DRAFT-terms.md", "DRAFT-privacy.md", "DRAFT-refunds.md", "DRAFT-reports-and-complaints.md"] as const;

/**
 * For each draft, up to `perFile` 40-character windows of plain body sentences (letters, digits, spaces, commas and
 * full stops only, so they survive bundling unescaped), plus the shared draft notice.
 */
export function draftPhrases(root: string, perFile = 4): string[] {
  const out = new Set<string>(["Not reviewed by a lawyer"]);
  for (const name of DRAFT_FILES) {
    const lines = readFileSync(path.join(root, "docs", "legal", name), "utf8").split(/\r?\n/);
    let taken = 0;
    for (const raw of lines) {
      if (taken >= perFile) break;
      const line = raw.trim();
      if (!line || /^(#|\||-|\*|\d+\.)/.test(line)) continue;
      const m = /[A-Za-z][A-Za-z0-9 ,.]{39}/.exec(line);
      if (!m) continue;
      out.add(m[0]);
      taken++;
    }
  }
  return [...out];
}

/** Every file below `dir` (recursively) whose text contains any of `phrases`, with the phrase found. */
export function filesContaining(dir: string, phrases: readonly string[], filter: (file: string) => boolean = () => true): { file: string; phrase: string }[] {
  const hits: { file: string; phrase: string }[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const full = path.join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (filter(full)) {
        const text = readFileSync(full, "latin1");
        const phrase = phrases.find((p) => text.includes(p));
        if (phrase) hits.push({ file: full, phrase });
      }
    }
  };
  walk(dir);
  return hits;
}
