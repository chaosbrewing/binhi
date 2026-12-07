import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, Navigate } from "react-router-dom";
import { api, ApiError, type LegalDocumentText } from "../api.js";
import { useAuth } from "../auth/AuthContext.js";
import { Logo } from "../components/Logo.js";
import { LEGAL_ORDER, type LegalSlug } from "./LegalFooter.js";
import "./legal.css";

/**
 * No legal text lives in the client (Task 7 fix 1). The page asks the server for it (GET /api/legal/:slug), which answers
 * only while the legal pages are published; tests/unit/legal-text.test.ts and e2e/legal.ts check that no client source
 * and no built client file contains draft text.
 */
export type LegalText = Pick<LegalDocumentText, "markdown">;
export { LEGAL_ORDER, type LegalSlug };

/** The two placeholders the page fills in from configuration (BINHI_REPORT_ADDRESS, BINHI_COMPLAINTS_ADDRESS). Every other bracket is shown as written. */
export const ADDRESS_TOKENS = ["[REPORT ADDRESS]", "[COMPLAINTS ADDRESS]"] as const;

export interface LegalAddresses {
  reportAddress: string | null;
  complaintsAddress: string | null;
}

type Block =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "table"; head: string[]; rows: string[][] };

/** The small part of Markdown the drafts use: headings, paragraphs, bulleted and numbered lists, tables, bold and code. */
export function parseLegalMarkdown(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (!line.trim()) {
      i++;
    } else if (heading) {
      blocks.push({ kind: "heading", level: heading[1]!.length as 1 | 2 | 3, text: heading[2]!.trim() });
      i++;
    } else if (/^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && (ordered ? /^\s*\d+\.\s+/ : /^\s*[-*]\s+/).test(lines[i]!)) {
        items.push(lines[i]!.replace(ordered ? /^\s*\d+\.\s+/ : /^\s*[-*]\s+/, ""));
        i++;
      }
      blocks.push({ kind: "list", ordered, items });
    } else if (line.trim().startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("|")) {
        if (!/^\s*\|[\s|:-]+\|\s*$/.test(lines[i]!)) rows.push(cells(lines[i]!));
        i++;
      }
      blocks.push({ kind: "table", head: rows[0] ?? [], rows: rows.slice(1) });
    } else {
      const para: string[] = [];
      while (i < lines.length && lines[i]!.trim() && !/^(#{1,3})\s/.test(lines[i]!) && !lines[i]!.trim().startsWith("|") && !/^\s*([-*]|\d+\.)\s+/.test(lines[i]!)) {
        para.push(lines[i]!.trim());
        i++;
      }
      blocks.push({ kind: "paragraph", text: para.join(" ") });
    }
  }
  return blocks;
}

function addressNode(address: string | null, key: string): ReactNode {
  if (!address) return <Fragment key={key}>{"[not set]"}</Fragment>;
  const href = address.startsWith("https://") ? address : `mailto:${address}`;
  return <a key={key} href={href}>{address}</a>;
}

/** Bold, code and the two configured addresses; everything else is plain text (React escapes it). */
export function renderInline(text: string, addresses: LegalAddresses): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[REPORT ADDRESS\]|\[COMPLAINTS ADDRESS\])/g;
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    const token = m[0];
    const key = `i${n++}`;
    if (token === "[REPORT ADDRESS]") out.push(addressNode(addresses.reportAddress, key));
    else if (token === "[COMPLAINTS ADDRESS]") out.push(addressNode(addresses.complaintsAddress, key));
    else if (token.startsWith("**")) out.push(<strong key={key}>{renderInline(token.slice(2, -2), addresses)}</strong>);
    else out.push(<code key={key}>{token.slice(1, -1)}</code>);
    last = m.index! + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** The text of one legal page, without the app around it. */
export function LegalDocument({ text, addresses }: { text: LegalText; addresses: LegalAddresses }) {
  const blocks = parseLegalMarkdown(text.markdown);
  return (
    <article className="legal-doc">
      {blocks.map((b, i) => {
        const inline = (t: string) => renderInline(t, addresses);
        if (b.kind === "heading") {
          const H = (`h${b.level}` as "h1" | "h2" | "h3");
          return <H key={i}>{inline(b.text)}</H>;
        }
        if (b.kind === "paragraph") return <p key={i}>{inline(b.text)}</p>;
        if (b.kind === "list") {
          const L = b.ordered ? "ol" : "ul";
          return <L key={i}>{b.items.map((item, j) => <li key={j}>{inline(item)}</li>)}</L>;
        }
        return (
          // A wide table scrolls inside its own box on a narrow screen; the box can take keyboard focus so it can be scrolled without a mouse.
          <div key={i} className="legal-table" tabIndex={0} role="region" aria-label={`Table: ${b.head.join(", ")}`}>
            <table>
              <thead><tr>{b.head.map((h, j) => <th key={j} scope="col">{inline(h)}</th>)}</tr></thead>
              <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{inline(c)}</td>)}</tr>)}</tbody>
            </table>
          </div>
        );
      })}
    </article>
  );
}

/**
 * /terms, /privacy, /refunds, /reports, /complaints. main.tsx renders this lazy page only inside LegalGate, so while the
 * legal pages are not published neither this code nor the text is requested. The check here repeats it for safety.
 */
export function LegalPage({ slug }: { slug: LegalSlug }) {
  const { loading, legal } = useAuth();
  const [doc, setDoc] = useState<LegalDocumentText | null>(null);
  const [error, setError] = useState<string | null>(null);
  const published = !loading && !!legal;
  // The routes reuse this component for every slug, so a reply can arrive after the person has moved to another
  // legal page (or retried). Only the latest request may set the text or the error.
  const latest = useRef(0);
  const load = useCallback(async () => {
    const request = ++latest.current;
    setError(null);
    setDoc(null);
    try {
      const text = await api.legalText(slug);
      if (request === latest.current) setDoc(text);
    } catch (err) {
      if (request === latest.current) setError(err instanceof ApiError ? err.message : "Could not load this page. Try again.");
    }
  }, [slug]);
  useEffect(() => {
    if (published) void load();
    return () => { latest.current++; };
  }, [published, load]);

  if (loading) return <div className="page-loading" role="status">Loading…</div>;
  if (!legal) return <Navigate to="/" replace />;
  return (
    <div className="shell">
      <header className="shell-header">
        <Link to="/" className="plain-link" aria-label="BINHI home"><Logo /></Link>
        <Link to="/" className="btn btn-ghost">Back to BINHI</Link>
      </header>
      <main className="shell-main narrow">
        {error ? (
          <div>
            <p className="form-error" role="alert">{error}</p>
            <button type="button" className="btn" onClick={() => void load()}>Try again</button>
          </div>
        ) : !doc ? (
          <div className="page-loading" role="status">Loading…</div>
        ) : (
          <LegalDocument text={doc} addresses={{ reportAddress: legal.reportAddress, complaintsAddress: legal.complaintsAddress }} />
        )}
      </main>
    </div>
  );
}
