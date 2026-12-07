/**
 * Legal pages, terms acceptance and "Export my data" on the web (Task 7). Disposable test database only; never remote.
 *
 * The legal texts are unreviewed drafts. Publishing them needs LEGAL_APPROVED_VERSION to equal BINHI_TERMS_VERSION, and
 * that value stays null, so this suite turns them on with the test-only bypass (NODE_ENV=test and
 * BINHI_LEGAL_TEST_BYPASS=1). Nothing here publishes anything.
 *
 * Run 0: startup refuses BINHI_LEGAL_PUBLISHED=true without the bypass.
 * Run 1, legal on, terms version 1: the five pages and the footer show when signed out; sign-up refuses without the
 *   box and works with it; "Export my data" downloads the JSON file.
 * Run 2, legal on, terms version 2: the same account is sent to the accept-now page before the studio, can still open
 *   the account page, and returns to where it was going after accepting.
 * Run 3, legal off (the shipped default): no footer, no terms box, the legal addresses and the accept-now page send
 *   the person on.
 * axe-core scans the new pages, light and dark (automation only, not a WCAG conformance claim).
 *
 * Evidence: e2e/screenshots/legal/ (ignored by git).
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { chromium, type BrowserContext, type Page } from "playwright";
import { getTestDatabaseUrl } from "../tests/test-database.js";
import { runMigrations } from "../src/server/db/migrate.js";
import { dismissWelcome } from "./onboarding-helpers.js";
import { draftPhrases, filesContaining } from "../tests/legal-phrases.js";

if (process.env.BINHI_E2E_BASE || process.argv.includes("--remote")) throw new Error("Legal tests run only against a local disposable test database.");
const database = getTestDatabaseUrl();
await runMigrations(database);
const output = "e2e/screenshots/legal";
mkdirSync(output, { recursive: true });

const H = { "x-binhi-request": "editor" };
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const axeSource = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const REPORT = "reports@binhi.test";
const COMPLAINTS = "complaints@binhi.test";
const LEGAL_ON = { BINHI_LEGAL_PUBLISHED: "true", BINHI_LEGAL_TEST_BYPASS: "1", BINHI_REPORT_ADDRESS: REPORT, BINHI_COMPLAINTS_ADDRESS: COMPLAINTS };
const PAGES = [
  { path: "/terms", title: "Terms of Service", h1: "BINHI Terms of Service (DRAFT)" },
  { path: "/privacy", title: "Privacy Policy", h1: "BINHI Privacy Policy (DRAFT)" },
  { path: "/refunds", title: "Refund and Cancellation Policy", h1: "BINHI Refund and Cancellation Policy (DRAFT)" },
  { path: "/reports", title: "Reports", h1: "BINHI reports and complaints (DRAFT)" },
  { path: "/complaints", title: "Complaints", h1: "BINHI reports and complaints (DRAFT)" },
];

const steps: { name: string; [key: string]: unknown }[] = [];
const record = (name: string, data = {}) => { steps.push({ name, ...data }); console.log(`PASS ${name} ${JSON.stringify(data)}`); };
const a11y: { surface: string; findings: number; rules: string[] }[] = [];
const pageOnly: { surface: string; findings: number; detail: unknown }[] = [];
// Created for this run only, held in memory only, never written to disk or printed.
const password = randomUUID() + randomUUID();
const cleanup: { ctx: BrowserContext; email: string }[] = [];
const servers: ChildProcess[] = [];
let serverLog = "";
let liveBase = "";
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let currentPage: Page | undefined;
let succeeded = false;

const serverEnv = (port: number, extra: Record<string, string>) => ({
  ...process.env, BINHI_DATABASE_URL: database, BINHI_PORT: String(port), BINHI_PUBLIC_URL: `http://127.0.0.1:${port}`,
  BINHI_SESSION_SECRET: "local-disposable-test-secret-only", BINHI_SERVE_BUILT_CLIENT: "true", NODE_ENV: "test",
  BINHI_AI_ENABLED: "", BINHI_LEGAL_PUBLISHED: "", BINHI_LEGAL_TEST_BYPASS: "", BINHI_TERMS_VERSION: "", BINHI_REPORT_ADDRESS: "", BINHI_COMPLAINTS_ADDRESS: "",
  ...extra,
});

async function boot(port: number, extra: Record<string, string>) {
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["--import", "tsx", "src/server/start.ts"], { env: serverEnv(port, extra), stdio: ["ignore", "pipe", "pipe"] });
  servers.push(server);
  liveBase = base;
  server.stdout!.on("data", (d) => { serverLog += String(d); });
  server.stderr!.on("data", (d) => { serverLog += String(d); });
  const deadline = Date.now() + 30000;
  while (!(await fetch(`${base}/api/health`).then((r) => r.ok).catch(() => false))) {
    if (Date.now() > deadline) throw new Error(`Test server failed: ${serverLog.slice(-1500)}`);
    await new Promise((r) => setTimeout(r, 150));
  }
  return { base, server };
}

/** Starts the server with `extra` and expects it to stop with a configuration error, never answering. */
async function refusesToStart(port: number, extra: Record<string, string>): Promise<string> {
  const server = spawn(process.execPath, ["--import", "tsx", "src/server/start.ts"], { env: serverEnv(port, extra), stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  server.stdout!.on("data", (d) => { log += String(d); });
  server.stderr!.on("data", (d) => { log += String(d); });
  const code = await new Promise<number | null>((resolve) => {
    const timer = setTimeout(() => { server.kill("SIGTERM"); resolve(-1); }, 30000);
    server.on("exit", (c) => { clearTimeout(timer); resolve(c); });
  });
  assert.notEqual(code, 0, "the server must not start");
  assert.notEqual(code, -1, `the server kept running: ${log.slice(-800)}`);
  return log;
}

async function scan(page: Page, surface: string, include?: string) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ path: axeSource });
  const run = (context: unknown) => page.evaluate(async ([ctx, tags]) => {
    const axe = (window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: { id: string; impact: string | null; nodes: { target: unknown[] }[] }[] }> } }).axe;
    const r = await axe.run(ctx as never, { runOnly: { type: "tag", values: tags as string[] }, resultTypes: ["violations"] });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, targets: v.nodes.map((n) => String(n.target)).slice(0, 3) }));
  }, [context, AXE_TAGS] as const);
  const found = await run(include ? { include: [[include]] } : { include: [["html"]] });
  a11y.push({ surface, findings: found.length, rules: found.map((f) => f.id) });
  if (include) {
    const whole = await run({ include: [["html"]] });
    pageOnly.push({ surface, findings: whole.length, detail: whole });
  }
  assert.deepEqual(found, [], `axe findings: ${surface}`);
}

async function setTheme(page: Page, theme: "light" | "dark") {
  await page.evaluate((t) => localStorage.setItem("binhi.editorTheme", t), theme);
  await page.reload();
}

const legalNav = (page: Page) => page.getByRole("navigation", { name: "Legal" });
const termsBox = (page: Page) => page.getByRole("checkbox", { name: "I agree to the BINHI Terms of Service." });
const pathOf = (page: Page) => new URL(page.url()).pathname;

try {
  browser = await chromium.launch({ headless: true });

  /* ----------------------------------------------- run 0: startup refuses */
  const refusal = await refusesToStart(4331, { BINHI_LEGAL_PUBLISHED: "true", BINHI_REPORT_ADDRESS: REPORT, BINHI_COMPLAINTS_ADDRESS: COMPLAINTS });
  assert.match(refusal, /BINHI configuration error/);
  assert.match(refusal, /LEGAL_APPROVED_VERSION/);
  record("startup refuses BINHI_LEGAL_PUBLISHED=true while LEGAL_APPROVED_VERSION is not the terms version");

  /* ----------------------------------------------- run 1: legal on, version 1 */
  const v1 = await boot(4332, { ...LEGAL_ON, BINHI_TERMS_VERSION: "1" });
  const anon = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const anonPage = await anon.newPage();
  currentPage = anonPage;
  anonPage.setDefaultTimeout(20000);
  const pageErrors: string[] = [];
  anonPage.on("pageerror", (e) => pageErrors.push(e.message));
  await anonPage.goto(`${v1.base}/signin`);
  await legalNav(anonPage).waitFor();
  const footerLinks = await legalNav(anonPage).getByRole("link").evaluateAll((as) => as.map((a) => [a.getAttribute("href"), a.textContent]));
  assert.deepEqual(footerLinks, PAGES.map((p) => [p.path, p.title]));
  record("signed out, the sign-in page has the Legal footer with the five links");
  for (const p of PAGES) {
    await legalNav(anonPage).getByRole("link", { name: p.title, exact: true }).click();
    await anonPage.waitForURL(`${v1.base}${p.path}`);
    await anonPage.getByRole("heading", { level: 1, name: p.h1 }).waitFor();
    const body = (await anonPage.locator(".legal-doc").textContent()) ?? "";
    assert.ok(body.includes("DRAFT. Not legal advice. Not reviewed by a lawyer. Not published."), `${p.path} keeps the draft notice`);
    assert.ok(/\[[^\]]+\]/.test(body), `${p.path} keeps its bracketed placeholders`);
    await anonPage.screenshot({ path: `${output}${p.path}.png`, fullPage: true });
    await scan(anonPage, `${p.path}, light`);
  }
  await anonPage.goto(`${v1.base}/reports`);
  await anonPage.getByRole("link", { name: REPORT }).first().waitFor();
  assert.equal(await anonPage.getByRole("link", { name: REPORT }).first().getAttribute("href"), `mailto:${REPORT}`);
  assert.ok(!((await anonPage.locator(".legal-doc").textContent()) ?? "").includes("[REPORT ADDRESS]"));
  await anonPage.goto(`${v1.base}/complaints`);
  assert.equal(await anonPage.getByRole("link", { name: COMPLAINTS }).first().getAttribute("href"), `mailto:${COMPLAINTS}`);
  const complaintsText = (await anonPage.locator(".legal-doc").textContent()) ?? "";
  assert.ok(!complaintsText.includes("Internal handling") && !complaintsText.includes("What the app needs"), "sections 3 and 4 are not shown");
  record("the five pages show the drafts with their notice and placeholders; only the two addresses are filled in; sections 3 and 4 stay hidden");
  await setTheme(anonPage, "dark");
  await anonPage.getByRole("heading", { level: 1 }).waitFor();
  await scan(anonPage, "/complaints, dark");
  await anonPage.goto(`${v1.base}/terms`);
  await anonPage.getByRole("heading", { level: 1, name: PAGES[0]!.h1 }).waitFor();
  await scan(anonPage, "/terms, dark");
  await setTheme(anonPage, "light");

  // Sign-up: the box is required.
  const email = `legal-${randomUUID()}@example.invalid`;
  await anonPage.goto(`${v1.base}/signup`);
  await anonPage.getByLabel("Your name").fill("Legal Test");
  await anonPage.getByLabel("Email").fill(email);
  await anonPage.getByLabel(/^Password/).fill(password);
  await termsBox(anonPage).waitFor();
  await scan(anonPage, "sign-up with the terms box, light", "form.auth-form");
  await anonPage.getByRole("button", { name: "Create account" }).click();
  const alert = anonPage.getByRole("alert").filter({ hasText: "Tick the box" });
  await alert.waitFor();
  assert.equal(pathOf(anonPage), "/signup");
  assert.ok(await termsBox(anonPage).evaluate((el) => el === document.activeElement), "focus moves to the box");
  const noAccount = await anon.request.post(`${v1.base}/api/auth/login`, { headers: H, data: { email, password } });
  assert.equal(noAccount.status(), 401, "no account was made without the box");
  record("sign-up without the box shows an alert, moves focus to the box and makes no account");
  await anonPage.screenshot({ path: `${output}/signup-refused.png`, fullPage: true });
  await termsBox(anonPage).check();
  await anonPage.getByRole("button", { name: "Create account" }).click();
  await anonPage.waitForURL(/\/sites\/new/);
  cleanup.push({ ctx: anon, email });
  const me = await anon.request.get(`${v1.base}/api/auth/me`).then((r) => r.json());
  assert.equal(me.termsRequired, false);
  record("sign-up with the box ticked lands on the new-site page with nothing left to accept");

  // Export my data.
  await anonPage.goto(`${v1.base}/account`);
  await dismissWelcome(anonPage);
  const exportButton = anonPage.getByRole("button", { name: "Export my data" });
  await exportButton.waitFor();
  const [download] = await Promise.all([anonPage.waitForEvent("download"), exportButton.click()]);
  const filename = download.suggestedFilename();
  assert.match(filename, /^binhi-export-\d{4}-\d{2}-\d{2}\.json$/);
  const file = await download.path();
  const data = JSON.parse(readFileSync(file!, "utf8"));
  assert.equal(data.account.email, email);
  assert.ok(Array.isArray(data.sites) && Array.isArray(data.projects) && Array.isArray(data.mediaIndex));
  assert.ok(!JSON.stringify(data).includes("passwordHash") && !JSON.stringify(data).includes("password_hash"));
  await anonPage.getByRole("status").filter({ hasText: filename }).waitFor();
  record("Export my data downloads the JSON file with the account and no password hash", { filename, keys: Object.keys(data) });
  await anonPage.screenshot({ path: `${output}/account-export.png`, fullPage: true });
  await scan(anonPage, "account page: Your data, light", "section[aria-labelledby='your-data-heading']");
  await setTheme(anonPage, "dark");
  await exportButton.waitFor();
  await scan(anonPage, "account page: Your data, dark", "section[aria-labelledby='your-data-heading']");
  await setTheme(anonPage, "light");
  assert.deepEqual(pageErrors, []);
  v1.server.kill("SIGTERM");

  /* ----------------------------------------------- run 2: legal on, version 2 */
  const v2 = await boot(4333, { ...LEGAL_ON, BINHI_TERMS_VERSION: "2" });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  currentPage = page;
  page.setDefaultTimeout(20000);
  const errors2: string[] = [];
  page.on("pageerror", (e) => errors2.push(e.message));
  await page.goto(`${v2.base}/signin`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /^Sign in$/ }).click();
  await page.waitForURL(`${v2.base}/terms/accept`);
  record("after the terms change to version 2, signing in leads to the accept-now page");
  await page.goto(`${v2.base}/projects`);
  await page.waitForURL(`${v2.base}/terms/accept`);
  const accept = page.getByRole("heading", { level: 1, name: "Accept the terms to continue" });
  await accept.waitFor();
  assert.ok(await accept.evaluate((el) => el === document.activeElement), "focus starts on the heading");
  await page.screenshot({ path: `${output}/accept-now.png`, fullPage: true });
  await scan(page, "accept-now page, light");
  await setTheme(page, "dark");
  await accept.waitFor();
  await scan(page, "accept-now page, dark");
  await setTheme(page, "light");
  await accept.waitFor();
  // The account page stays open without accepting, so export and delete stay reachable.
  await page.getByRole("link", { name: "export your data or delete your account" }).click();
  await page.waitForURL(`${v2.base}/account`);
  await page.getByRole("button", { name: "Export my data" }).waitFor();
  record("the studio sends the account to the accept-now page; the account page stays open");
  // Back to a studio page, then accept.
  await page.goto(`${v2.base}/projects`);
  await page.waitForURL(`${v2.base}/terms/accept`);
  await accept.waitFor();
  await page.getByRole("button", { name: "Accept and continue" }).click();
  await page.getByRole("alert").filter({ hasText: "Tick the box" }).waitFor();
  await page.getByRole("checkbox", { name: "I agree to the BINHI Terms of Service." }).check();
  await page.getByRole("button", { name: "Accept and continue" }).click();
  await page.waitForURL(`${v2.base}/projects`);
  const me2 = await ctx.request.get(`${v2.base}/api/auth/me`).then((r) => r.json());
  assert.equal(me2.termsRequired, false);
  record("accepting version 2 returns the person to the page they were going to");
  assert.deepEqual(errors2, []);
  v2.server.kill("SIGTERM");

  /* ----------------------------------------------- run 3: legal off (default) */
  const off = await boot(4334, {});
  const ctx3 = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page3 = await ctx3.newPage();
  currentPage = page3;
  page3.setDefaultTimeout(20000);
  // Every response the browser receives while legal is off, to check none of them carries draft text.
  // Every address the browser loaded while legal is off. The bodies are fetched again afterwards, because a page that
  // has already moved on often no longer holds them.
  const offUrls = new Set<string>();
  const legalRequests: string[] = [];
  page3.on("response", (r) => { offUrls.add(r.url()); });
  page3.on("request", (r) => { if (new URL(r.url()).pathname.startsWith("/api/legal/")) legalRequests.push(r.url()); });
  await page3.goto(`${off.base}/signup`);
  await page3.getByRole("button", { name: "Create account" }).waitFor();
  await page3.waitForTimeout(500);
  assert.equal(await termsBox(page3).count(), 0, "no terms box");
  assert.equal(await legalNav(page3).count(), 0, "no Legal footer");
  for (const p of [...PAGES.map((x) => x.path), "/terms/accept"]) {
    await page3.goto(`${off.base}${p}`);
    await page3.waitForURL((u) => u.pathname === "/signin" || u.pathname === "/");
    assert.equal(await page3.locator(".legal-doc").count(), 0, `${p} shows no legal text`);
  }
  const offMe = await ctx3.request.get(`${off.base}/api/auth/me`).then((r) => r.json());
  assert.equal(offMe.legal, null);
  assert.equal(offMe.termsRequired, false);
  const html = await ctx3.request.get(`${off.base}/terms`).then((r) => r.text());
  assert.ok(!html.includes("Not reviewed by a lawyer"), "the page HTML carries no draft text");
  // Task 7 fix 1: the draft text must not be reachable from the running app while unpublished.
  const phrases = draftPhrases(process.cwd());
  assert.deepEqual(legalRequests, [], "the page asks for no legal text while legal is off");
  for (const slug of [...PAGES.map((x) => x.path.slice(1)), "nope"]) {
    const r = await ctx3.request.get(`${off.base}/api/legal/${slug}`);
    assert.equal(r.status(), 404, `/api/legal/${slug} answers 404 while off`);
    const body = await r.text();
    assert.ok(!phrases.some((p) => body.includes(p)), `/api/legal/${slug} carries no draft text`);
  }
  const carrying: string[] = [];
  let scripts = 0;
  for (const url of offUrls) {
    if (new URL(url).pathname.endsWith(".js")) scripts++;
    const body = await ctx3.request.get(url).then((r) => r.text(), () => "");
    if (phrases.some((p) => body.includes(p))) carrying.push(url);
  }
  assert.ok(scripts > 0, "the check above looked at the scripts the page loaded");
  assert.deepEqual(carrying, [], "no response the browser received while legal was off carries draft text");
  const builtHits = filesContaining("dist/client", phrases).map((h) => `${h.file}: ${h.phrase}`);
  assert.deepEqual(builtHits, [], "no built client file contains draft text");
  record("legal off: no terms box, no footer, the legal addresses show no text and send the person on; /api/legal/* answers 404; no response and no built client file carries draft text", { phrases: phrases.length, addresses: offUrls.size, scripts, builtClientChecked: "dist/client" });
  succeeded = true;
} finally {
  if (!succeeded) {
    console.error(serverLog.slice(-1500));
    await currentPage?.screenshot({ path: `${output}/failure.png`, fullPage: true }).catch(() => {});
  }
  let cleanupFailed = false;
  for (const { ctx, email } of cleanup) {
    try {
      const login = await ctx.request.post(`${liveBase}/api/auth/login`, { headers: H, data: { email, password } });
      if (login.status() !== 200) throw new Error("login");
      const deleted = await ctx.request.delete(`${liveBase}/api/auth/account`, { headers: H, data: { password } });
      if (deleted.status() !== 200) throw new Error("delete");
    } catch {
      cleanupFailed = true;
      console.error("A disposable legal test account could not be cleaned up.");
    }
  }
  if (cleanupFailed) succeeded = false;
  writeFileSync(`${output}/evidence.json`, JSON.stringify({ passed: succeeded, steps, accessibility: { tool: "axe-core", tags: AXE_TAGS, scans: a11y.length, findings: a11y.reduce((n, s) => n + s.findings, 0), surfaces: a11y, wholePageScansNotAsserted: pageOnly, note: "automation only, not a WCAG conformance claim" } }, null, 2));
  await browser?.close();
  for (const s of servers) s.kill("SIGTERM");
}
assert.ok(succeeded, "Legal journey or cleanup failed.");
console.log(`Legal journey passed: ${steps.length} checks, ${a11y.length} axe scans with 0 findings`);
