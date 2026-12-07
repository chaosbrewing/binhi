/**
 * BINHI-ONBOARD-001 on the web: the guided tutorial for signed-in people on the studio routes.
 * Disposable test database and throwaway local accounts only; never supports remote mode.
 * Screenshots and evidence stay in the ignored e2e/screenshots.
 *
 * Six behaviours, each driven through the interface (clicks, as a person would):
 *   1. sign up (and the tutorial draws nothing on the sign-in and sign-up screens)
 *   2. the tutorial starts (Welcome on Today, then Start Tutorial shows step 1)
 *   3. a step completes (step 1 on Next, step 2 when the person creates a design)
 *   4. progress survives a reload (the Resume prompt offers the step it stopped at)
 *   5. Skip works (Skip tutorial ends it, and a reload does not bring it back)
 *   6. a second account starts fresh, and signing out leaks nothing to it
 * Then an automated accessibility scan (axe-core) of the tutorial's own surfaces. That is automation
 * only: it finds some problems and says nothing about conformance to WCAG.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { chromium, type BrowserContext, type Page } from "playwright";
import { getTestDatabaseUrl } from "../tests/test-database.js";
import { runMigrations } from "../src/server/db/migrate.js";

if (process.env.BINHI_E2E_BASE || process.argv.includes("--remote")) throw new Error("Onboarding tests run only against a local disposable test database.");
const database = getTestDatabaseUrl();
await runMigrations(database);
const port = 4313;
const base = `http://127.0.0.1:${port}`;
const output = "e2e/screenshots/onboarding";
mkdirSync(output, { recursive: true });
const server = spawn(process.execPath, ["--import", "tsx", "src/server/start.ts"], {
  env: { ...process.env, BINHI_DATABASE_URL: database, BINHI_PORT: String(port),
    BINHI_PUBLIC_URL: base, BINHI_SESSION_SECRET: "local-disposable-test-secret-only",
    BINHI_SERVE_BUILT_CLIENT: "true", NODE_ENV: "test" },
  stdio: ["ignore", "pipe", "pipe"],
});
let serverLog = "";
server.stdout.on("data", data => { serverLog += String(data); });
server.stderr.on("data", data => { serverLog += String(data); });
const steps: { name: string; [key: string]: unknown }[] = [];
const record = (name: string, data = {}) => { steps.push({ name, ...data }); console.log(`PASS ${name} ${JSON.stringify(data)}`); };
// Created for this run only, held in memory only, never written to disk or printed.
const password = randomUUID() + randomUUID();
const cleanup: { ctx: BrowserContext; email: string }[] = [];
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let currentPage: Page | undefined;
let succeeded = false;
const H = { "x-binhi-request": "editor" };
const a11y: { surface: string; findings: number; rules: string[] }[] = [];
const pageScans: { surface: string; findings: number; detail: unknown }[] = [];

const axeSource = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/**
 * axe-core over the tutorial's own surfaces: everything inside `.binhi-onboarding` (the dialogs, the card, the Resume
 * prompt, the Help popover, the live region) and the Help button. Contrast is still measured against whatever is behind
 * them. Fails on any finding. `pageToo` also scans the whole page and records that count separately (not asserted).
 */
async function scan(page: Page, surface: string, pageToo = false) {
  // The surfaces fade and slide in; scanning mid-transition would measure contrast at a half-faded opacity.
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== "running"));
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ path: axeSource });
  const run = (context: unknown) => page.evaluate(async ([ctx, tags]) => {
    const axe = (window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: { id: string; impact: string | null; nodes: { target: unknown[] }[] }[] }> } }).axe;
    const r = await axe.run(ctx as never, { runOnly: { type: "tag", values: tags as string[] }, resultTypes: ["violations"] });
    return r.violations.map(v => ({ id: v.id, impact: v.impact, targets: v.nodes.map(n => String(n.target)).slice(0, 3) }));
  }, [context, AXE_TAGS] as const);
  const found = await run({ include: [[".binhi-onboarding"], ["#onb-help-button"]] });
  a11y.push({ surface, findings: found.length, rules: found.map(f => f.id) });
  if (pageToo) {
    const whole = await run({ include: [["html"]] });
    pageScans.push({ surface, findings: whole.length, detail: whole });
  }
  assert.deepEqual(found, [], `axe findings on the tutorial's own surfaces: ${surface}`);
}

const welcome = (p: Page) => p.getByRole("dialog", { name: "Welcome to BINHI." });
const card = (p: Page) => p.locator("#onb-card");
const resumePrompt = (p: Page) => p.getByRole("group", { name: "Resume tutorial" });
const helpButton = (p: Page) => p.getByRole("button", { name: "Help", exact: true });
const helpPopover = (p: Page) => p.getByRole("dialog", { name: "Help" });
const hosts = (p: Page) => p.locator("[data-onb-host], .binhi-onboarding").count();
const keyFor = (userId: string) => `binhi.onboarding.v1:${userId}`;
const stored = (page: Page, userId: string) => page.evaluate(k => localStorage.getItem(k), keyFor(userId));
const storedKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("binhi.onboarding.v1:")).sort());
const meId = async (ctx: BrowserContext) => (await ctx.request.get(`${base}/api/auth/me`).then(r => r.json())).user.id as string;

async function waitFor(cond: () => Promise<boolean>, what: string, ms = 15000) {
  const deadline = Date.now() + ms;
  while (!(await cond())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}
async function signup(ctx: BrowserContext, page: Page, who: string) {
  const email = `onboarding-${who}-${randomUUID()}@example.invalid`;
  await page.goto(`${base}/signup`);
  await page.getByLabel("Your name").fill(`Tutorial ${who}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/\/sites\/new/);
  cleanup.push({ ctx, email });
  return email;
}
async function helpStatus(page: Page) {
  await helpButton(page).click();
  await helpPopover(page).waitFor();
  const text = await helpPopover(page).locator('[data-onb="status"]').innerText();
  await page.keyboard.press("Escape");
  await helpPopover(page).waitFor({ state: "hidden" });
  return text;
}

try {
  const deadline = Date.now() + 30000;
  while (true) {
    if (await fetch(`${base}/api/health`).then(r => r.ok).catch(() => false)) break;
    if (Date.now() > deadline) throw new Error(`Test server failed: ${serverLog.slice(-1500)}`);
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  currentPage = page;
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  page.setDefaultTimeout(20000);

  /* ------------------------------------------------ 1. sign up; nothing on the sign-in screens */
  for (const path of ["/signin", "/signup"]) {
    await page.goto(`${base}${path}`);
    await page.getByRole("heading", { level: 1 }).first().waitFor();
    await page.waitForTimeout(500);
    assert.equal(await hosts(page), 0, `no tutorial on ${path}`);
  }
  const emailA = await signup(ctx, page, "A");
  const userA = await meId(ctx);
  await page.waitForTimeout(300);
  assert.equal(await hosts(page), 0, "no tutorial on the Website Builder start page (not a studio route)");
  record("sign up works, and the tutorial draws nothing on sign-in, sign-up or outside the studio routes", { account: "A" });

  /* ------------------------------------------------ 2. the tutorial starts */
  await page.goto(base);
  await page.getByRole("heading", { name: "What will you create today?" }).waitFor();
  await welcome(page).waitFor();
  await scan(page, "Welcome dialog on Today", true);
  await page.screenshot({ path: `${output}/01-welcome.png` });
  await welcome(page).getByRole("button", { name: "Start Tutorial" }).click();
  await card(page).and(page.locator('[data-step="1"]')).waitFor();
  assert.equal(await card(page).getByRole("heading", { name: "Your workspace" }).count(), 1);
  assert.match(await card(page).innerText(), /Step 1 of 7/);
  assert.equal(await welcome(page).count(), 0, "Welcome closes when the tutorial starts");
  assert.equal(await stored(page, userA).then(s => JSON.parse(s!).status), "IN_PROGRESS", "progress is stored under the account's own key");
  assert.deepEqual(await storedKeys(page), [keyFor(userA)]);
  await scan(page, "Step 1 card on Today");
  await page.screenshot({ path: `${output}/02-step-1.png` });
  record("the tutorial starts: Welcome on Today, then step 1 of 7");

  /* ------------------------------------------------ 3. a step completes */
  await card(page).getByRole("button", { name: "Next", exact: true }).click(); // step 1 is informational: Next is the step
  await card(page).and(page.locator('[data-step="2"]')).waitFor();
  await page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "Design Studio" }).click();
  await page.waitForURL(/\/studio\/design$/);
  await card(page).and(page.locator('[data-step="2"]')).waitFor();
  await page.locator("button.preset-card", { hasText: "Instagram post" }).first().click();
  await page.waitForURL(/\/studio\/design\/[^/]+$/);
  const designId = /\/studio\/design\/([^/?#]+)/.exec(page.url())![1]!;
  // Observed state, not a click-through: the design is open in the editor, so step 2 is verified and step 3 follows.
  await card(page).and(page.locator('[data-step="3"]')).waitFor();
  const afterStep2 = JSON.parse((await stored(page, userA))!);
  assert.deepEqual(afterStep2.verified, [1, 2]);
  assert.equal(afterStep2.projectId, designId);
  assert.equal(afterStep2.step, 3);
  await scan(page, "Step 3 card in the design editor");
  await page.screenshot({ path: `${output}/03-step-3-editor.png` });
  record("a step completes: step 1 on Next, step 2 when a design is created and open", { verified: afterStep2.verified });

  /* ------------------------------------------------ 4. progress survives a reload */
  await page.reload();
  await page.locator(".design-topbar").waitFor();
  assert.equal(await card(page).count(), 0, "a reload pauses the tutorial: no card until the person resumes");
  assert.deepEqual(JSON.parse((await stored(page, userA))!), afterStep2, "stored progress is unchanged by the reload");
  await page.goto(base);
  await resumePrompt(page).waitFor();
  assert.match(await resumePrompt(page).innerText(), /Pick up your tutorial at step 3\?/);
  await scan(page, "Resume prompt on Today");
  await resumePrompt(page).getByRole("button", { name: "Resume" }).click();
  await card(page).and(page.locator('[data-step="3"]')).waitFor();
  record("progress survives a reload: the Resume prompt offers step 3 and Resume returns to it");

  /* ------------------------------------------------ 5. Skip works */
  await helpButton(page).click();
  await helpPopover(page).waitFor();
  await scan(page, "Help menu (tutorial in progress)");
  await page.keyboard.press("Escape");
  await helpPopover(page).waitFor({ state: "hidden" });
  await card(page).getByRole("button", { name: "Skip tutorial" }).click();
  await card(page).waitFor({ state: "detached" });
  const skipped = JSON.parse((await stored(page, userA))!);
  assert.equal(skipped.status, "SKIPPED");
  assert.deepEqual(skipped.verified, [1, 2], "what was verified stays recorded");
  assert.equal(await helpStatus(page), "Finished with skipped steps (2 of 7 done)");
  await page.reload();
  await page.getByRole("heading", { name: "What will you create today?" }).waitFor();
  await page.waitForTimeout(800);
  assert.equal(await welcome(page).count() + await card(page).count() + await resumePrompt(page).count(), 0, "a skipped tutorial does not come back on reload");
  assert.equal(await helpStatus(page), "Finished with skipped steps (2 of 7 done)");
  record("Skip works: the tutorial ends, stays skipped after a reload, and Help says so");

  /* ------------------------------------------------ 6. a second account starts fresh */
  const storedA = await stored(page, userA);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.waitForURL(/\/signin/);
  await page.waitForTimeout(500);
  assert.equal(await hosts(page), 0, "nothing of the tutorial is left on the sign-in screen after Sign out");
  assert.equal(await stored(page, userA), storedA, "signing out keeps the account's own progress and changes nothing");
  const emailB = await signup(ctx, page, "B");
  assert.notEqual(emailB, emailA);
  const userB = await meId(ctx);
  assert.notEqual(userB, userA);
  await page.goto(base);
  await page.getByRole("heading", { name: "What will you create today?" }).waitFor();
  await welcome(page).waitFor();
  assert.equal(await resumePrompt(page).count(), 0, "the second account is not offered the first account's step");
  assert.equal(await card(page).count(), 0);
  assert.deepEqual(await storedKeys(page), [keyFor(userA)], "the second account has stored nothing yet; the first account's key is the only one");
  await welcome(page).getByRole("button", { name: "Skip for Now" }).click();
  await welcome(page).waitFor({ state: "hidden" });
  assert.equal(await helpStatus(page), "Skipped", "the second account's own status, not the first account's");
  assert.equal(JSON.parse((await stored(page, userB))!).status, "SKIPPED");
  assert.equal(await stored(page, userA), storedA, "the first account's progress is untouched by the second account");
  assert.deepEqual(await storedKeys(page), [keyFor(userA), keyFor(userB)].sort());
  record("a second account starts fresh; each account keeps its own progress under its own key");

  assert.deepEqual(pageErrors, []);
  succeeded = true;
} finally {
  if (!succeeded) {
    console.error(serverLog.slice(-1200));
    await currentPage?.screenshot({ path: `${output}/failure.png`, fullPage: true }).catch(() => {});
  }
  // API deletes only accounts created by this journey; never truncates an app database.
  let cleanupFailed = false;
  for (const { ctx, email } of cleanup) {
    try {
      const login = await ctx.request.post(`${base}/api/auth/login`, { headers: H, data: { email, password } });
      assert.equal(login.status(), 200);
      const deleted = await ctx.request.delete(`${base}/api/auth/account`, { headers: H, data: { password } });
      assert.equal(deleted.status(), 200);
    } catch { cleanupFailed = true; console.error("A disposable onboarding test account could not be cleaned up."); }
  }
  if (cleanupFailed) succeeded = false;
  const findings = a11y.reduce((n, s) => n + s.findings, 0);
  writeFileSync(`${output}/evidence.json`, JSON.stringify({ passed: succeeded, steps, accessibility: { tool: "axe-core", tags: AXE_TAGS, scans: a11y.length, findings, surfaces: a11y, wholePageScansNotAsserted: pageScans, note: "automation only, not a WCAG conformance claim" } }, null, 2));
  await browser?.close();
  server.kill("SIGTERM");
}
assert.ok(succeeded, "Onboarding journey or cleanup failed.");
console.log(`Onboarding journey passed: ${steps.length} behaviours; accessibility scans: ${a11y.length}, findings: ${a11y.reduce((n, s) => n + s.findings, 0)}`);
