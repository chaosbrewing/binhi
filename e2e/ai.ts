/**
 * AI drafting on the web (Task 5). Disposable test database only; never remote.
 *
 * Run 1, AI on: the server starts with BINHI_AI_ENABLED=true, a marker key and
 * BINHI_AI_ENDPOINT pointing at a loopback fake of the OpenAI Responses API
 * (tests/fake-openai.ts), so no real key and no real call. A new account sees
 * "Draft with AI" with the notice line, drafts, lands in the design editor with
 * the notice banner, sees the drafts-left count fall, and is refused with a
 * plain message once the day's allowance is used. axe-core scans /ai, Home with
 * the notice line, and the editor banner, light and dark (automation only, not
 * a WCAG conformance claim).
 *
 * Run 2, AI off (the shipped default): no button, no notice line, no nav entry,
 * /ai sends you home, the status says disabled and a draft is refused.
 *
 * Evidence: e2e/screenshots/ai/ (ignored by git).
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { chromium, type BrowserContext, type Page } from "playwright";
import { getTestDatabaseUrl } from "../tests/test-database.js";
import { runMigrations } from "../src/server/db/migrate.js";
import { dismissWelcome } from "./onboarding-helpers.js";
import { DRAFT_TITLE, MARKER_KEY, startFakeOpenAi } from "../tests/fake-openai.js";

if (process.env.BINHI_E2E_BASE || process.argv.includes("--remote")) throw new Error("AI tests run only against a local disposable test database.");
const database = getTestDatabaseUrl();
await runMigrations(database);
const output = "e2e/screenshots/ai";
mkdirSync(output, { recursive: true });

const NOTICE = "Drafted by AI. Check every fact, name, date and price.";
const CONSENT = "Draft with AI sends your description to OpenAI through BINHI's server. BINHI doesn't keep your description, and the draft is saved as a new project in your account. OpenAI may keep the request for up to 30 days to check for abuse and doesn't use it to train its models. Don't include passwords or other people's personal details. Check every fact, name, date and price in the draft.";
const SENTENCE = "a quote about patience for Rosa";
const H = { "x-binhi-request": "editor" };
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const axeSource = createRequire(import.meta.url).resolve("axe-core/axe.min.js");

const steps: { name: string; [key: string]: unknown }[] = [];
const record = (name: string, data = {}) => { steps.push({ name, ...data }); console.log(`PASS ${name} ${JSON.stringify(data)}`); };
const a11y: { surface: string; findings: number; rules: string[] }[] = [];
// Created for this run only, held in memory only, never written to disk or printed.
const password = randomUUID() + randomUUID();
const cleanup: { base: string; ctx: BrowserContext; email: string }[] = [];
const servers: ChildProcess[] = [];
let serverLog = "";
/** The server that is up; both servers share the disposable database, so either can delete either run's accounts. */
let liveBase = "";
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let currentPage: Page | undefined;
let succeeded = false;
const fake = await startFakeOpenAi();

async function boot(port: number, extra: Record<string, string>) {
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["--import", "tsx", "src/server/start.ts"], {
    env: { ...process.env, BINHI_DATABASE_URL: database, BINHI_PORT: String(port), BINHI_PUBLIC_URL: base, BINHI_SESSION_SECRET: "local-disposable-test-secret-only", BINHI_SERVE_BUILT_CLIENT: "true", NODE_ENV: "test", BINHI_AI_ENABLED: "", BINHI_OPENAI_API_KEY: "", BINHI_AI_ENDPOINT: "", ...extra },
    stdio: ["ignore", "pipe", "pipe"],
  });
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

async function signup(base: string, ctx: BrowserContext, page: Page) {
  const email = `ai-${randomUUID()}@example.invalid`;
  await page.goto(`${base}/signup`);
  await page.getByLabel("Your name").fill("AI Test");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/\/sites\/new/);
  cleanup.push({ base, ctx, email });
}

async function home(base: string, page: Page) {
  await page.goto(base);
  await page.getByRole("heading", { name: "What will you create today?" }).waitFor();
  await dismissWelcome(page);
}

/** Whole-page findings recorded but not asserted (pre-existing content outside this task's surfaces). */
const pageOnly: { surface: string; findings: number; detail: unknown }[] = [];
/**
 * axe-core with the same tags as the other suites. Fails on any finding inside `include` (the whole page by default).
 * When `include` narrows the scan to this task's own surface, the whole page is also scanned and recorded, not asserted.
 */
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

const draftButton = (page: Page) => page.getByRole("button", { name: "Draft with AI", exact: true });
const promptBox = (page: Page) => page.getByLabel("Describe what you want to create");
const draftsLeft = (page: Page) => page.locator(".studio-home-hero .ai-drafts-left");
const aiNav = (page: Page) => page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "AI drafting" });

try {
  browser = await chromium.launch({ headless: true });

  /* ------------------------------------------------------------- run 1: AI on */
  const on = await boot(4314, { BINHI_AI_ENABLED: "true", BINHI_OPENAI_API_KEY: MARKER_KEY, BINHI_AI_ENDPOINT: fake.endpoint });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  currentPage = page;
  page.setDefaultTimeout(20000);
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  const responses: string[] = [];
  page.on("response", async (r) => {
    if (r.url().includes("/api/ai/")) responses.push(await r.text().catch(() => ""));
  });
  await signup(on.base, ctx, page);
  await home(on.base, page);
  await draftButton(page).waitFor();
  const consent = page.locator("#ai-consent-line");
  assert.equal((await consent.textContent())?.trim(), CONSENT);
  assert.ok(await consent.isVisible(), "the notice line is visible next to the button");
  assert.equal(await draftButton(page).getAttribute("aria-describedby"), "ai-consent-line");
  assert.equal((await draftsLeft(page).textContent())?.trim(), "5 AI drafts left today.");
  await aiNav(page).waitFor();
  record("AI on: Home shows Draft with AI, the notice line and 5 drafts left; the nav has AI drafting");
  await page.screenshot({ path: `${output}/home-ai-on.png`, fullPage: true });
  await scan(page, "home with the notice line, light");
  await setTheme(page, "dark");
  await draftButton(page).waitFor();
  await scan(page, "home with the notice line, dark");
  await setTheme(page, "light");
  await draftButton(page).waitFor();

  // Empty prompt: a plain message, nothing sent.
  await draftButton(page).click();
  await page.getByText("Add what you want to create before drafting.").waitFor();
  assert.equal(fake.received.length, 0);

  await promptBox(page).fill(SENTENCE);
  await draftButton(page).click();
  await page.waitForURL(/\/studio\/design\/prj_[a-z0-9]+/);
  const banner = page.locator(".ai-draft-notice");
  await banner.waitFor();
  assert.equal((await banner.getByRole("status").textContent())?.trim(), NOTICE);
  await page.getByRole("heading", { name: DRAFT_TITLE }).waitFor({ state: "attached" });
  assert.equal(fake.received.length, 2);
  record("draft: lands in the design editor with the notice banner; OpenAI fake got two calls", { url: page.url().replace(on.base, "") });
  await page.screenshot({ path: `${output}/editor-banner.png`, fullPage: true });
  await scan(page, "design editor: the AI banner, light", ".ai-draft-notice");
  await setTheme(page, "dark");
  await banner.waitFor();
  await scan(page, "design editor: the AI banner, dark", ".ai-draft-notice");
  await setTheme(page, "light");
  await banner.waitFor();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await banner.waitFor({ state: "detached" });
  record("the banner can be dismissed");

  await home(on.base, page);
  await page.waitForFunction(() => document.querySelector(".studio-home-hero .ai-drafts-left")?.textContent?.trim() === "4 AI drafts left today.");
  record("drafts left fell from 5 to 4");

  // The /ai page: plan and drafts left, no key field.
  await aiNav(page).click();
  await page.waitForURL(/\/ai$/);
  await page.getByRole("heading", { level: 1, name: "AI drafting" }).waitFor();
  assert.equal((await page.locator(".ai-drafts-left").textContent())?.trim(), "4 of 5");
  assert.equal((await page.locator(".ai-page-notice").textContent())?.trim(), CONSENT);
  assert.equal(await page.locator("input").count(), 0, "no key field or any other input on /ai");
  record("/ai shows the plan, 4 of 5 drafts left and the notice, with no key field");
  await page.screenshot({ path: `${output}/ai-page.png`, fullPage: true });
  await scan(page, "/ai, light");
  await setTheme(page, "dark");
  await page.getByRole("heading", { level: 1, name: "AI drafting" }).waitFor();
  await scan(page, "/ai, dark");
  await setTheme(page, "light");

  // Use three more through the API, then the last one through the page.
  for (let i = 0; i < 3; i++) {
    const r = await ctx.request.post(`${on.base}/api/ai/drafts`, { headers: H, data: { sentence: `${SENTENCE} ${i}` } });
    assert.equal(r.status(), 201);
  }
  await home(on.base, page);
  await page.waitForFunction(() => document.querySelector(".studio-home-hero .ai-drafts-left")?.textContent?.trim() === "1 AI draft left today.");
  await promptBox(page).fill(SENTENCE);
  await draftButton(page).click();
  await page.waitForURL(/\/studio\/design\/prj_[a-z0-9]+/);
  await home(on.base, page);
  await page.waitForFunction(() => document.querySelector(".studio-home-hero .ai-drafts-left")?.textContent?.trim() === "0 AI drafts left today.");
  record("drafts left reached 0 after five drafts");

  const sentBefore = fake.received.length;
  await promptBox(page).fill(SENTENCE);
  await draftButton(page).click();
  const refusal = page.getByRole("alert").filter({ hasText: "today's AI drafts" });
  await refusal.waitFor();
  assert.equal((await refusal.textContent())?.trim(), "You have used all of today's AI drafts. You can draft again after midnight UTC.");
  assert.equal(fake.received.length, sentBefore, "nothing sent once the allowance is used");
  assert.match(page.url(), /\/$/);
  record("refused with the plain message after the allowance; nothing sent");
  await page.screenshot({ path: `${output}/home-refused.png`, fullPage: true });

  for (const body of responses) assert.ok(!body.includes(MARKER_KEY) && !body.includes("MARKER"), "no AI response carries the key");
  assert.ok(!serverLog.includes(MARKER_KEY) && !serverLog.includes(SENTENCE), "the server log holds neither the key nor the sentence");
  for (const r of fake.received) assert.ok(!r.raw.includes(cleanup[0]!.email), "OpenAI fake never received the email");
  record("the key is in no page response and the server log holds neither the key nor the sentence", { aiResponses: responses.length });
  assert.deepEqual(pageErrors, []);
  on.server.kill("SIGTERM");

  /* ----------------------------------------------------- run 2: AI off (default) */
  const off = await boot(4315, {});
  const ctx2 = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page2 = await ctx2.newPage();
  currentPage = page2;
  page2.setDefaultTimeout(20000);
  const consoleErrors: string[] = [];
  page2.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  const statusCalls: number[] = [];
  page2.on("response", (r) => { if (r.url().endsWith("/api/ai/status")) statusCalls.push(r.status()); });
  await signup(off.base, ctx2, page2);
  await home(off.base, page2);
  await page2.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "Projects" }).waitFor();
  await page2.waitForTimeout(500);
  assert.equal(await draftButton(page2).count(), 0, "no Draft with AI button");
  assert.equal(await page2.locator("#ai-consent-line").count(), 0, "no notice line");
  assert.equal(await page2.locator(".ai-drafts-left").count(), 0, "no drafts-left line");
  assert.equal(await aiNav(page2).count(), 0, "no AI drafting nav entry");
  assert.ok(statusCalls.every((s) => s === 200), `status answered 200 (disabled): ${statusCalls.join(",")}`);
  await page2.goto(`${off.base}/ai`);
  await page2.waitForURL(new RegExp(`${off.base.replace(/\./g, "\\.")}/$`));
  const status = await ctx2.request.get(`${off.base}/api/ai/status`).then((r) => r.json());
  assert.equal(status.enabled, false);
  const refused = await ctx2.request.post(`${off.base}/api/ai/drafts`, { headers: H, data: { sentence: SENTENCE } });
  assert.equal(refused.status(), 403);
  assert.equal((await refused.json()).error.code, "AI_DISABLED");
  assert.deepEqual(consoleErrors, []);
  record("AI off: no button, no notice line, no nav entry; /ai sends you home; status disabled; drafts refused 403", { statusCalls });
  await page2.screenshot({ path: `${output}/home-ai-off.png`, fullPage: true });

  // Signed out, the status is 401 and the sign-in page makes no AI request at all.
  const anon = await browser.newContext();
  const anonPage = await anon.newPage();
  const anonAi: string[] = [];
  anonPage.on("request", (r) => { if (r.url().includes("/api/ai/")) anonAi.push(r.url()); });
  await anonPage.goto(`${off.base}/signin`);
  await anonPage.getByRole("button", { name: /sign in/i }).first().waitFor();
  assert.deepEqual(anonAi, []);
  assert.equal((await anon.request.get(`${off.base}/api/ai/status`)).status(), 401);
  await anon.close();
  record("signed out: the sign-in page asks nothing about AI; the status route answers 401");
  succeeded = true;
} finally {
  if (!succeeded) {
    console.error(serverLog.slice(-1500));
    await currentPage?.screenshot({ path: `${output}/failure.png`, fullPage: true }).catch(() => {});
  }
  let cleanupFailed = false;
  for (const { ctx, email } of cleanup) {
    try {
      const target = liveBase;
      const login = await ctx.request.post(`${target}/api/auth/login`, { headers: H, data: { email, password } });
      if (login.status() !== 200) throw new Error("login");
      const deleted = await ctx.request.delete(`${target}/api/auth/account`, { headers: H, data: { password } });
      if (deleted.status() !== 200) throw new Error("delete");
    } catch {
      cleanupFailed = true;
      console.error("A disposable AI test account could not be cleaned up.");
    }
  }
  if (cleanupFailed) succeeded = false;
  writeFileSync(`${output}/evidence.json`, JSON.stringify({ passed: succeeded, steps, accessibility: { tool: "axe-core", tags: AXE_TAGS, scans: a11y.length, findings: a11y.reduce((n, s) => n + s.findings, 0), surfaces: a11y, wholePageScansNotAsserted: pageOnly, note: "automation only, not a WCAG conformance claim" } }, null, 2));
  await browser?.close();
  for (const s of servers) s.kill("SIGTERM");
  await fake.close();
}
assert.ok(succeeded, "AI journey or cleanup failed.");
console.log(`AI journey passed: ${steps.length} checks, ${a11y.length} axe scans with 0 findings`);
