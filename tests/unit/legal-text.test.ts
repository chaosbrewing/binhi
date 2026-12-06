/**
 * The five legal texts the app can show (Task 7). They are unreviewed drafts kept as data; this file makes sure they
 * still equal the drafts in docs/legal/, and that they cannot be approved while a bracketed placeholder is left in them.
 * The texts live on the server only (Task 7 fix 1): nothing under src/client or src/core may contain them.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TERMS } from "../../src/server/legal/terms.js";
import { PRIVACY } from "../../src/server/legal/privacy.js";
import { REFUNDS } from "../../src/server/legal/refunds.js";
import { REPORTS } from "../../src/server/legal/reports.js";
import { COMPLAINTS } from "../../src/server/legal/complaints.js";
import { ADDRESS_TOKENS } from "../../src/client/legal/LegalPage.js";
import { LEGAL_APPROVED_VERSION } from "../../src/server/legal-approved.js";
import { draftPhrases, filesContaining } from "../legal-phrases.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const draft = (name: string) => readFileSync(path.join(root, "docs", "legal", name), "utf8").replace(/\r\n/g, "\n");
const ALL = [TERMS, PRIVACY, REFUNDS, REPORTS, COMPLAINTS];

/** Bracketed placeholders such as [COMPANY LEGAL NAME], apart from the two addresses the page fills in from configuration. */
const placeholders = (text: string) => (text.match(/\[[^\]\n]+\]/g) ?? []).filter((p) => !(ADDRESS_TOKENS as readonly string[]).includes(p));

describe("legal texts are the drafts, unchanged", () => {
  it("terms, privacy and refunds equal their draft files", () => {
    expect(TERMS.markdown).toBe(draft("DRAFT-terms.md"));
    expect(PRIVACY.markdown).toBe(draft("DRAFT-privacy.md"));
    expect(REFUNDS.markdown).toBe(draft("DRAFT-refunds.md"));
  });

  it("reports and complaints are the two public halves of DRAFT-reports-and-complaints.md", () => {
    const whole = draft("DRAFT-reports-and-complaints.md");
    const section = (start: string, end: string) => whole.slice(whole.indexOf(start), whole.indexOf(end)).trimEnd();
    const intro = whole.slice(0, whole.indexOf("## 1. Reporting")).trimEnd();
    // Reports: the title, notice, version, the reason and section 1, as written.
    expect(REPORTS.markdown.trimEnd()).toBe(`${intro}\n\n${section("## 1. Reporting", "## 2. Complaints")}`);
    // Complaints: the same title, notice and version lines, then section 2, as written.
    const header = whole.slice(0, whole.indexOf("Version: DRAFT-0.1") + "Version: DRAFT-0.1".length);
    expect(COMPLAINTS.markdown.trimEnd()).toBe(`${header}\n\n${section("## 2. Complaints", "## 3. Internal handling")}`);
    // Section 3 is marked "not public" and section 4 is a list for the app; neither is shown.
    for (const t of [REPORTS, COMPLAINTS]) {
      expect(t.markdown).not.toContain("## 3. Internal handling");
      expect(t.markdown).not.toContain("## 4. What the app needs");
    }
  });

  it("keeps the placeholders and the DRAFT notice as they are in the drafts", () => {
    expect(TERMS.markdown).toContain("[COMPANY LEGAL NAME]");
    expect(PRIVACY.markdown).toContain("marked deleted, not erased");
    for (const t of ALL) expect(t.markdown).toContain("**DRAFT. Not legal advice. Not reviewed by a lawyer. Not published.**");
    expect(REPORTS.markdown).toContain("[REPORT ADDRESS]");
    expect(COMPLAINTS.markdown).toContain("[COMPLAINTS ADDRESS]");
  });
});

describe("approval", () => {
  it("LEGAL_APPROVED_VERSION is not set while any of the five texts still has a bracketed placeholder", () => {
    const left = ALL.flatMap((t) => placeholders(t.markdown).map((p) => `${t.slug}: ${p}`));
    if (LEGAL_APPROVED_VERSION !== null) expect(left, "approved text must have no placeholder left").toEqual([]);
    // Today the drafts are full of placeholders, so the approved version must still be null. The commit that records the
    // founder's approval of reviewed text must change the two assertions below deliberately, not delete them in passing.
    expect(left.length).toBeGreaterThan(0);
    expect(LEGAL_APPROVED_VERSION).toBeNull();
  });

  it("finds placeholders the way the rule needs", () => {
    expect(placeholders("Run by [COMPANY LEGAL NAME] in [COUNTRY].")).toEqual(["[COMPANY LEGAL NAME]", "[COUNTRY]"]);
    expect(placeholders("Write to [REPORT ADDRESS] or [COMPLAINTS ADDRESS].")).toEqual([]);
    expect(placeholders("within [2] business days")).toEqual(["[2]"]);
  });
});

describe("the drafts stay out of the client", () => {
  it("no file under src/client or src/core contains a phrase from any draft", () => {
    const phrases = draftPhrases(root);
    expect(phrases.length).toBeGreaterThan(8);
    const hits = [...filesContaining(path.join(root, "src", "client"), phrases), ...filesContaining(path.join(root, "src", "core"), phrases)]
      .map((h) => `${path.relative(root, h.file)}: ${h.phrase}`);
    expect(hits).toEqual([]);
  });

  it("the server copies do contain those phrases, so the check above is not empty", () => {
    const hits = filesContaining(path.join(root, "src", "server", "legal"), draftPhrases(root));
    expect(hits.length).toBeGreaterThanOrEqual(4);
  });
});
