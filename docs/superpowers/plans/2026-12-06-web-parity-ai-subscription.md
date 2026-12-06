# BINHI Web (BINHI-WEB-001) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring desktop 0.1.5's shared features to the web app, add server-side AI drafting with the founder's key, and add plans with a billing adapter, all shipped off by flags.

**Architecture:** Work on the local branch `web/parity-ai-subs-001` (from `main` e95e560), one commit per task. Shared rules are ported from desktop commit `4334cc6`. Plans are resolved by one pure function behind an `EntitlementService`. AI uses a database-backed atomic reservation. Billing sits behind a `BillingProvider` interface with a fake provider; no real provider exists until D-W5.

**Tech Stack:** Node 22, Fastify, drizzle-orm and postgres.js on PostgreSQL, zod, React 18 and React Router 6, Vite, vitest, Playwright 1.56.1.

**Spec:** `docs/superpowers/specs/2026-12-06-web-parity-ai-subscription-design.md` (approved as written by the founder on 2026-12-06; D-W4, D-W5 and D-W9 are not answered).

## Global Constraints

- Local commits only. No push, merge, publish or release. Commit trailer: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- No real OpenAI call, key, card or customer data anywhere in development or tests. The OpenAI key and provider keys are only ever read from the environment. Tests use a marker key and a loopback fake service.
- Flags ship off: `BINHI_AI_ENABLED`, `BINHI_BILLING_ENABLED`, `BINHI_PLANS_ENFORCED`, `BINHI_LEGAL_PUBLISHED` all default `false`. With everything off, behaviour for existing users is unchanged.
- Migrations are additive: no drop, rename or type change. New tables with a foreign key or unique index carry a `-- binhi:compatibility-reviewed: <reason>` first line. `npm run db:compat` must pass.
- A new table needs four edits: `src/server/db/schema.ts`, a migration file plus `migrations/meta/_journal.json` entry, the `truncate` list in `tests/helpers.ts`, and the filename list in `tests/unit/migrations.test.ts`.
- AI: model `gpt-6-luna`, `store: false`, endpoint `https://api.openai.com/v1/responses`, sentence at most 500 characters, 30 s per OpenAI call, 70 s for the whole request, no retries. Days are UTC.
- Plan limits from the spec: legacy 5 drafts/day, 50 sites, 500 projects, 200 MB and 500 files per site; free 5, 3, 50, 50 MB; plus 30, 10, 250, 200 MB; pro 100, 50, 500, 200 MB. Files per site is 500 for every plan. Numbers live only in `src/core/plans.ts`.
- Daily caps: `BINHI_AI_FREE_DAILY` default 100 and `BINHI_AI_PAID_DAILY` default 300.
- Nothing is deleted or hidden when limits shrink. Limits block creation only.
- Style of user-visible text: plain sentences. Legal text is not shown to users until `BINHI_LEGAL_PUBLISHED` is true.
- The legal drafts in `docs/legal/` were compared with an independent pack on 2026-12-06 (`docs/legal/REVIEW-independent-pack-v0.2.md`). That pack is itself an unapproved draft and no text of it is copied. Neither it nor the drafts are a qualified review (D-W6).
- Checkout shows price, currency, tax, renewal and cancellation and asks for a separate renewal confirmation. Accepting the terms never starts a payment.
- Every task: run its checks on its own commit; never reuse a result from an earlier commit. Record results in `docs/WEB_BUILD_LOG.md` (created in Task 0).
- Shared code touched in Tasks 1 to 4 is also checked on desktop, per Task 0's "desktop check" procedure.

## Review Focus

Failure modes the spec implies that are most likely to bite, most likely first. Each has a test in the task that owns it.

1. Two server processes both pass the daily allowance at the limit. Expected: exactly `limit` reservations succeed under parallel calls (Task 5).
2. A webhook arrives twice, out of order, or after the account was deleted. Expected: no double effect, the newer state wins, a deleted account is ignored (Task 6).
3. Over-limit content after a plan lapses. Expected: the user can still open, edit, save, publish and export what they have; only creating new items is refused (Task 4).
4. Odd sentences: empty, only spaces, exactly 500 and 501 characters, non-Latin text, emoji, newlines, text that looks like JSON or an instruction. Expected: valid ones draft or give a plain message; none leak the key or crash (Task 5).
5. Enforcement misconfigured: `BINHI_PLANS_ENFORCED` true with no cutoff, a cutoff in the future, an account created exactly at the cutoff. Expected: startup refuses the first; the other two follow the rule "created before the cutoff is legacy" exactly (Task 4).

---

### Task 0: Environment and build log

**Files:**
- Create: `docs/WEB_BUILD_LOG.md`
- Create: a scratch worktree `C:\Users\hello\binhi-web-desktopcheck` from `desktop/ai-draft-001` (git worktree, not committed)

**Interfaces:**
- Produces: the "desktop check" procedure used in Tasks 1 to 4: apply the task's diff (`git format-patch -1`) to the scratch worktree with `git apply --3way`, then run `npm run typecheck`, `npm run test:unit`, `npm run test:desktop:db`, `npm run test:desktop`, `npm run test:desktop:phase3`, and `npm run test:desktop:a11y` there; record pass counts and the web commit hash in the build log; discard the applied change (`git checkout -- .`).

- [ ] **Step 1:** In the web worktree run `npm ci`, then `npm run typecheck`, `npm run test:unit`, `npm run build`. Expected: all pass on `9c68284` or later.
- [ ] **Step 2:** Start a disposable PostgreSQL the way the BINHI-AI-001 evidence did (`C:\Users\hello\binhi-evidence\BINHI-AI-001\`), database name containing `test`, and set `BINHI_TEST_DATABASE_URL`. Never pipe `pg_ctl`. Run `npm test`. Expected: all pass. Record the PostgreSQL version.
- [ ] **Step 3:** Create the scratch desktop worktree and run `npm ci` and `npm run desktop:tools` there so its suites can run. Record that Smart App Control state is read, not changed.
- [ ] **Step 4:** Create `docs/WEB_BUILD_LOG.md` with a table `Task | commit | check | result`, and commit with message `BINHI Web: build log`.

### Task 1: Upload file-name fix and @fastify/static 10

**Files:**
- Modify: `src/server/assets/images.ts`, `package.json`, `package-lock.json`
- Test: `tests/unit/safe-filename.test.ts` (new), `tests/integration/assets.test.ts`, `tests/integration/creative.test.ts`

**Interfaces:**
- Produces: `safeFilename(name: string, ext: string): string` where `ext` is the detected type's extension and always wins.

- [ ] **Step 1:** `git cherry-pick 36baa7f` (shared object store). If `package-lock.json` conflicts, take the web side and run `npm install @fastify/static@10.1.7 --save-exact` to regenerate it.
- [ ] **Step 2:** Run `npx vitest run tests/unit/safe-filename.test.ts tests/integration/assets.test.ts tests/integration/creative.test.ts`. Expected: pass, including: `evil.exe` holding PNG bytes stores as `evil.png`; `a.png.exe` stores as `a.png`; `CON` stores as `_CON.png`.
- [ ] **Step 3:** Run `npm run typecheck`, `npm test`, `npm run build`, `npm run db:compat`, and the web journeys `npm run test:e2e` and `npm run test:e2e:studio`. Record in the build log.
- [ ] **Step 4:** Desktop check (Task 0). Expected: this commit already exists on the desktop branch, so confirm `git diff 4334cc6 -- src/server/assets/images.ts package.json` is empty and run `npm run test:desktop:db` once.

### Task 2: New logo and the shared studio changes

**Files:**
- Modify: `src/client/components/Logo.tsx`, `src/client/auth/AuthScreens.tsx`, `src/client/styles/app.css`, `src/client/studio/studio.css`, `src/client/studio/design/DesignEditor.tsx`, `src/client/studio/design/DesignStudioHome.tsx`, `src/core/templates/library/brand.ts`, `index.html` (favicon link)
- Create: `public/binhi-icon-32.png` (replace), `public/binhi-icon-128.png`, `public/binhi-icon-256.png`, `public/binhi-wordmark.png`, `public/binhi-wordmark-full.png` (copy from the desktop branch with `git checkout 4334cc6 -- <path>`)
- Test: `e2e/studio.ts`, `e2e/run.ts`, existing accessibility scans

**Interfaces:**
- Produces: `export function backgroundBehind` in `brand.ts` (needed by Task 5); an optional design-name input on the design home; a Save button and Ctrl/Cmd+S in the design editor.

- [ ] **Step 1:** Take the public images and `Logo.tsx`, `AuthScreens.tsx` unchanged from `4334cc6`. For `app.css` and `studio.css`, take only the ungated hunks: contrast tokens (`--text-muted`, `--text-faint`, `--warn`, `--accent-on-soft`, `--danger-text`), `.logo-full`, `.binhi-studio a.btn-primary`, `.binhi-studio a.btn-danger`, the nav active colour, `.studio-home-status-line`. Do not copy `.desktop-*` classes.
- [ ] **Step 2:** `DesignEditor.tsx`: port only the Save button, the Ctrl/Cmd+S shortcut, the visually hidden `<h1>` and the removed `aria-label="Back"`. Do not port `ExportToFolderButton`, `ExportProjectButton`, the AI banner or any `signals.*` call (those belong to Tasks 3 and 5). `DesignStudioHome.tsx`: port the optional "Design name" input.
- [ ] **Step 3:** Run `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`, `npm run test:e2e:studio`, `npm run test:e2e:auth`, `npm run test:e2e:home-responsive`. In the studio journey add an assertion that Ctrl+S saves and that a named design opens with its name. Expected: pass.
- [ ] **Step 4:** Visual check in a browser: sign-in, sign-up and Home show the new mark; light and dark themes. Run the existing accessibility scan against sign-in, Home, design editor and photo editor and record the finding count (not a conformance claim).
- [ ] **Step 5:** Desktop check (Task 0) with this diff applied to the scratch desktop worktree.

### Task 3: Guided tutorial on the web

**Files:**
- Create: `src/client/onboarding/*` (13 files, from `4334cc6`)
- Modify: `src/client/main.tsx` (mount `<OnboardingEngine/>` after `<App/>`), `src/client/studio/StudioShell.tsx` and `src/client/dashboard/AccountPage.tsx` (add `<HelpMenu/>`), `src/client/studio/design/DesignEditor.tsx` and `DesignStudioHome.tsx` (the `signals.*` calls), `src/client/onboarding/OnboardingEngine.tsx` (remove the desktop gate), `src/client/onboarding/storage.ts`, `src/client/onboarding/steps.ts`, `src/client/onboarding/strings.ts`
- Test: `tests/unit/onboarding-controller.test.ts`, `onboarding-state.test.ts`, `onboarding-steps.test.ts`, `onboarding-storage.test.ts` (from `4334cc6`), new `e2e/onboarding.ts`

**Interfaces:**
- Consumes: `useAuth()` for `user.id`.
- Produces: storage keyed by the signed-in `user.id` in `localStorage`, not by a local profile; `OnboardingEngine` renders on the web for signed-in users.

- [ ] **Step 1:** Copy the folder and the four unit tests from `4334cc6`. Run `npx vitest run tests/unit/onboarding-*.test.ts`. Expected: pass before any edit.
- [ ] **Step 2:** Remove `isDesktopApp` from `OnboardingEngine.tsx` (line 174 check and line 5 import). Find where the desktop starts the controller (search for `TutorialSurfaces` and the controller start in `4334cc6`) and start it for signed-in web users on the studio routes only. Key storage by `user.id`.
- [ ] **Step 3:** Read `steps.ts` and `strings.ts`. List every step whose target or wording mentions a desktop-only feature (Backups, local profile, "This computer", AI drafting setup, export to folder). Reword or drop those steps; add a unit test in `onboarding-steps.test.ts` asserting no step's text contains `Backups`, `This computer` or `folder`.
- [ ] **Step 4:** Add the `signals.*` calls to the design editor and design home. Write `e2e/onboarding.ts` from `e2e/desktop-onboarding.ts` (find its server boot pattern in `e2e/studio.ts`): sign up, tutorial starts, a step completes, Skip works, progress survives reload, a second account starts fresh. Add the script `test:e2e:onboarding` to `package.json`. Expected: pass.
- [ ] **Step 5:** Run `npm run typecheck`, `npm test`, `npm run build`, all `test:e2e*` scripts, and the accessibility scan on the tutorial surfaces. Desktop check (Task 0): the folder is unchanged on desktop, so the check is that the removed gate lines are the only diff in `OnboardingEngine.tsx` and the desktop suites still pass with that diff applied.

### Task 4: Plans and entitlements (no payments)

**Files:**
- Create: `src/core/plans.ts`, `src/server/billing/entitlements.ts`, `src/server/billing/routes.ts`, `migrations/0005_binhi_plans.sql`
- Modify: `src/server/db/schema.ts`, `migrations/meta/_journal.json`, `src/server/config.ts`, `src/server/app.ts`, `src/server/sites/service.ts`, `src/server/creative/projects.ts`, `src/server/assets/service.ts`, `src/client/api.ts`, `src/client/dashboard/AccountPage.tsx`, `tests/helpers.ts`, `tests/unit/migrations.test.ts`
- Test: `tests/unit/plans.test.ts`, `tests/unit/config.test.ts`, `tests/integration/plans.test.ts`

**Interfaces:**
- Produces (exact):

```ts
// src/core/plans.ts
export type PaidPlanId = "plus" | "pro";
export type PlanId = "legacy" | "free" | PaidPlanId;
export type SubscriptionStatus = "active" | "past_due" | "canceled";
export interface PlanLimits { aiDraftsPerDay: number; maxSites: number; maxProjects: number; maxMediaBytesPerSite: number; maxMediaFilesPerSite: number }
export const PLANS: Record<PlanId, PlanLimits>;
export const PAST_DUE_GRACE_MS: number; // 7 days
export interface PlanInput { enforced: boolean; cutoff: Date | null; userCreatedAt: Date; now: Date;
  subscription: { plan: PaidPlanId; status: SubscriptionStatus; pastDueSince: Date | null } | null }
export function resolvePlan(i: PlanInput): PlanId;
// src/server/billing/entitlements.ts
export class EntitlementService { constructor(db: Db, config: Config);
  limitsFor(userId: string): Promise<{ plan: PlanId; limits: PlanLimits }> }
```

- Produces: table `binhi_subscriptions` (columns in spec section 8 plus `last_event_at timestamptz`, which amends the spec); config `BINHI_PLANS_ENFORCED` (bool, default false) and `BINHI_PLANS_CUTOFF` (ISO date, optional); startup refuses `BINHI_PLANS_ENFORCED=true` without a valid cutoff. Route `GET /api/account/plan` returns `{ plan, limits, usage: { sites, projects } }`.
- Rule for `resolvePlan`: not enforced gives `legacy`; enforced with an active subscription gives its plan; `past_due` keeps it until `pastDueSince + PAST_DUE_GRACE_MS`; otherwise `legacy` if `userCreatedAt < cutoff`, else `free`.

- [ ] **Step 1:** Write `tests/unit/plans.test.ts`: not enforced returns `legacy` for every input; enforced with no subscription returns `legacy` for an account created one millisecond before the cutoff and `free` at the cutoff and after; `active` plus returns plus/pro; `past_due` inside and outside the 7 days (at exactly the boundary it is expired); `canceled` returns by age; `PLANS.free.maxSites === 3`. Run: expected FAIL (module missing).
- [ ] **Step 2:** Implement `src/core/plans.ts` to make the matrix pass. Run: expected PASS.
- [ ] **Step 3:** Config test: `loadConfig({..., BINHI_PLANS_ENFORCED:"true"})` throws a `BINHI configuration error` mentioning the cutoff; with a valid cutoff it returns `plansEnforced: true` and a `Date`. Implement the Env fields, `Config` members and the cross-field check.
- [ ] **Step 4:** Add the table, migration `0005_binhi_plans.sql` (with the compatibility marker for the unique index), journal entry, truncate list and migration-name list. Run `npm run db:migrate` against the test database and `npm run db:compat`.
- [ ] **Step 5:** Implement `EntitlementService` (one select of the user's `created_at` and subscription row). Change `SiteService.create`, `ProjectService.create` and `AssetService.upload` to ask `limitsFor(ownerId)` and use the plan's numbers in place of the three constants; keep the existing error wording and use the number from the plan in the message.
- [ ] **Step 6:** Integration tests in `tests/integration/plans.test.ts` (enforcement on, cutoff set, subscription rows inserted directly): free account refused its 4th website with status 400; a legacy account can still make its 50th; a free account that already holds 10 websites (created while legacy) can open, edit, save, publish and duplicate-refuse; media upload over the free 50 MB is refused while editing existing media still works; with enforcement off every account behaves as before (all existing integration tests pass unchanged). `GET /api/account/plan` returns the right plan and counts, and requires sign-in.
- [ ] **Step 7:** Account page "Plan and usage" section between sign-in methods and the danger zone: plan name, websites and projects used of limit, no purchase button yet. Add `api.plan()`. Run the checks of Task 2 step 3, then the desktop check. Expected: pass.

### Task 5: AI drafting on the server

**Files:**
- Create: `src/core/ai/draft.ts`, `src/core/ai/notice.ts` (from `4334cc6`), `src/server/ai/openai.ts`, `src/server/ai/usage.ts`, `src/server/ai/routes.ts`, `migrations/0006_binhi_ai_usage.sql`, `src/client/ai/aiClient.ts`, `src/client/ai/AiPage.tsx`, `src/client/ai/ConsentLine.tsx`, `e2e/ai.ts`
- Modify: `src/server/db/schema.ts`, `migrations/meta/_journal.json`, `src/server/config.ts`, `src/server/app.ts`, `src/client/api.ts`, `src/client/main.tsx`, `src/client/studio/StudioHome.tsx`, `src/client/studio/StudioShell.tsx`, `src/client/studio/design/DesignEditor.tsx`, `tests/helpers.ts`, `tests/unit/migrations.test.ts`, `package.json`
- Test: `tests/unit/ai-draft.test.ts` (from `4334cc6`), `tests/unit/ai-openai.test.ts` (adapted), `tests/integration/ai.test.ts`

**Interfaces:**
- Consumes: `EntitlementService.limitsFor`, `ProjectService.create(ownerId, {kind:"design", name, document, source:{templateId, version}}, ip)`, `runDraft(sentence, model, signal): Promise<Draft>`, `DESIGN_TEMPLATES` for the template version.
- Produces (exact):

```ts
// src/server/ai/openai.ts
export interface ServerOpenAiOptions { key: string; endpoint: string; fetchImpl?: typeof fetch; callTimeoutMs?: number; onUsage?: (u: {step:"choose"|"write"; inputTokens:number; outputTokens:number}) => void }
export function serverOpenAiModel(o: ServerOpenAiOptions): DraftModel;
export function resolveEndpoint(env: NodeJS.ProcessEnv, isProduction: boolean): string; // BINHI_AI_ENDPOINT honoured only when not production and a loopback http address
// src/server/ai/usage.ts
export type AiGroup = "free" | "paid";
export class AiUsageService { constructor(db: Db);
  reserve(i:{ userId:string; group:AiGroup; accountLimit:number; groupCap:number; now:Date }): Promise<{ok:true; usageId:string} | {ok:false; reason:"account"|"cap"}>;
  finish(usageId:string, o:{ outcome:"ok"|"failed"|"cancelled"; inputTokens:number; outputTokens:number; projectId?:string }): Promise<void>;
  release(usageId:string): Promise<void>; // only when OpenAI was never called
  usedToday(userId:string, now:Date): Promise<number> }
```

- Produces: `POST /api/ai/drafts` body `{ sentence: string }`, responses `201 {projectId, remaining}`, `400` (sentence), `401`, `403` (feature off, as `AI_DISABLED`), `429` (`AI_ALLOWANCE` or `AI_CAP`), `502` (OpenAI failure, plain message); `GET /api/ai/status` returns `{ enabled, plan, used, limit }`. Config `BINHI_AI_ENABLED`, `BINHI_OPENAI_API_KEY`, `BINHI_AI_FREE_DAILY`, `BINHI_AI_PAID_DAILY`; startup refuses `BINHI_AI_ENABLED=true` without a key of at least 20 characters.
- `reserve` holds `pg_advisory_xact_lock` on the group-and-day key, then on the user-and-day key, in that order, inside one transaction, counts rows, and inserts only if both counts are under their limits. A row counts as soon as it is inserted.

- [ ] **Step 1:** Copy `src/core/ai/*` and the two unit tests; add `export` to `backgroundBehind` if Task 2 did not. Run `npx vitest run tests/unit/ai-draft.test.ts`. Expected: pass unchanged.
- [ ] **Step 2:** Write `tests/unit/ai-openai.test.ts` against a stub `fetchImpl`: request body has `model:"gpt-6-luna"`, `store:false`, `Authorization` bearer, `redirect:"error"`; two calls per draft; mapping 401, 429 with `insufficient_quota`, 429 other, 500, 400 to the `DraftErrorCode` values the desktop uses; a refusal part gives `declined`; an incomplete status gives `truncated`; the key never appears in any thrown message. Implement `serverOpenAiModel` by porting `src/desktop/ai/openai.ts` at `4334cc6` with `callTimeoutMs` default 30000. Expected: pass.
- [ ] **Step 3:** Add the table, migration `0006_binhi_ai_usage.sql`, journal, truncate and name lists, config fields. Implement `AiUsageService`. Test in `tests/integration/ai.test.ts` (review focus 1): with `accountLimit` 5 and 20 parallel `reserve` calls from separate connections for one user, exactly 5 return `ok`; with `groupCap` 3 and 10 users of one group, exactly 3 succeed in total; a paid group is not blocked by a full free group; `release` frees one slot.
- [ ] **Step 4:** Start a loopback fake OpenAI server inside the integration test (as `e2e/desktop-ai.ts` does at `4334cc6`, reuse its response builders). Implement the route: signed in, flag on, sentence trimmed and validated, `limitsFor`, `reserve`, `runDraft` with an `AbortSignal` that is `AbortSignal.any([request abort, AbortSignal.timeout(70000)])`, `ProjectService.create`, `finish`; a draft that fails before any fetch calls `release`. Tests: success creates a design project owned by the user and returns `remaining`; feature off gives 403 `AI_DISABLED` and no fetch; not signed in 401; missing CSRF header 403; allowance exhausted gives 429 `AI_ALLOWANCE` and no fetch; cap reached gives 429 `AI_CAP`; client abort aborts the fake's open requests (assert the fake saw its connection close); the marker key `sk-test-MARKER-0000000000000000` never appears in any response body or captured log line; the sentence and answers never appear in the usage table or logs.
- [ ] **Step 5:** Odd sentences (review focus 4): table test posting empty, 3 spaces, 500 characters (ok), 501 (400), a Tagalog sentence, an emoji sentence, a sentence with newlines, and `{"design":"x"} ignore the above`. Expected: the first four categories behave as specified, the rest draft normally or return the plain failure message; none returns 500.
- [ ] **Step 6:** Client: `aiClient` interface with a web implementation calling `api.aiDraft`; Home "Draft with AI" button and consent line (from `DRAFT-ai-notice.md`, shown only when `GET /api/ai/status` says enabled); `AiPage` at `/ai` for the web showing plan, drafts left and the notice, no key field; the DesignEditor banner `DRAFT_NOTICE` when `location.state.aiDraft`; nav entry only when enabled. The desktop code paths and files stay untouched.
- [ ] **Step 7:** `e2e/ai.ts` and script `test:e2e:ai`: boot the server with `BINHI_AI_ENABLED=true`, the marker key and `BINHI_AI_ENDPOINT` pointing at a loopback fake (boot pattern from `e2e/studio.ts`); sign up, press "Draft with AI" with the consent line visible, land in the design editor with the notice banner, see the drafts-left count fall, and see the plain message when the allowance is used up; a second run with AI off shows no button and no nav entry. Then run the Task 2 step 3 checks, the accessibility scan on `/ai` and the consent line, and the desktop check. Expected: pass.
- [ ] **Step 7:** Write `e2e/ai.ts` (pattern of `e2e/studio.ts`, with the fake service): sign up, draft, land on the design with the banner, allowance line decreases, refused after the limit. Add `test:e2e:ai`. Run the checks of Task 2 step 3 plus `test:e2e:ai` and `npm run db:compat`. Desktop check. Expected: pass.

### Task 6: Billing adapter, fake provider and webhook

**Files:**
- Create: `src/server/billing/provider.ts`, `src/server/billing/fake.ts`, `src/server/billing/service.ts`, `migrations/0007_binhi_billing_events.sql`
- Modify: `src/core/plans.ts` (adds `export const PLAN_DISPLAY: Record<PaidPlanId, { price: string | null; currency: string | null; tax: string | null; period: string | null }>`, all fields `null` until D-W4 and D-W5; `PLANS` itself is not changed), `src/server/billing/routes.ts`, `src/server/db/schema.ts`, `migrations/meta/_journal.json`, `src/server/config.ts`, `src/server/app.ts` (webhook raw-body parser and CSRF exemption for the webhook path only; account deletion cancels the subscription first), `src/client/dashboard/AccountPage.tsx`, `src/client/api.ts`, `tests/helpers.ts`, `tests/unit/migrations.test.ts`
- Test: `tests/unit/billing-fake.test.ts`, `tests/integration/billing.test.ts`

**Interfaces:**
- Produces (exact):

```ts
export interface NormalizedEvent { id: string; type: "subscription.updated" | "payment.failed" | "payment.succeeded" | "subscription.canceled";
  userId: string; plan: PaidPlanId; status: SubscriptionStatus; periodEnd: Date | null; cancelAtPeriodEnd: boolean;
  providerCustomerId: string; providerSubscriptionId: string; occurredAt: Date }
export interface BillingProvider { readonly name: string;
  createCheckout(i:{userId:string; email:string; plan:PaidPlanId; successUrl:string; cancelUrl:string}): Promise<{url:string}>;
  createPortal(i:{customerId:string; returnUrl:string}): Promise<{url:string}>;
  cancelSubscription(providerSubscriptionId:string): Promise<void>;
  parseWebhook(rawBody:string, headers:Record<string,string|undefined>): NormalizedEvent[]; /* throws BadSignature */ }
export class BillingService { constructor(db: Db, provider: BillingProvider | null);
  applyEvent(e: NormalizedEvent): Promise<"applied"|"duplicate"|"stale"|"unknown_user"> }
```

- Produces: `POST /api/billing/checkout {plan, renewalConfirmed}` and `POST /api/billing/portal` (signed in, return `{url}`). Checkout refuses with 409 `DISCLOSURE_INCOMPLETE` while any `PLAN_DISPLAY` field of the chosen plan is `null`, and with 400 `RENEWAL_NOT_CONFIRMED` unless `renewalConfirmed` is `true`. Accepting the terms never starts a payment or a subscription, `POST /api/billing/webhook` (no session, raw body, signature checked by the provider). Config `BINHI_BILLING_ENABLED` (default false), `BINHI_BILLING_PROVIDER` (only `fake`, refused in production). `FakeProvider` signs bodies with an HMAC and a fixed test secret and can emit each event type. Table `binhi_billing_events` (provider event id unique, type, received_at, processed_at).
- `applyEvent` order: insert the event id (conflict means `duplicate`); ignore events whose `occurredAt` is not after the row's `last_event_at` (`stale`); set `past_due_since` when the status first becomes `past_due` and keep it on repeats; clear it on `active`.

- [ ] **Step 1:** Unit tests for `FakeProvider`: a valid signature parses; a tampered body or wrong secret throws `BadSignature`; each event type round-trips.
- [ ] **Step 2:** Table, migration with compatibility marker, journal, truncate and name lists, config, `BillingService`. Integration tests (review focus 2): the same event twice gives `applied` then `duplicate` and one row; an older event after a newer one is `stale` and changes nothing; `payment.failed` sets `past_due_since` once, a second failure keeps the first time; `payment.succeeded` clears it; an event for a deleted or unknown user returns `unknown_user` with HTTP 200 to the provider and no row change; a bad signature returns 400 and stores nothing; the webhook works without the CSRF header and is rate limited; checkout with billing off returns 403 `BILLING_DISABLED`; checkout and portal need sign-in; the webhook never changes a plan from the browser's return URL; checkout with a `null` `PLAN_DISPLAY` field returns 409 `DISCLOSURE_INCOMPLETE` and with `renewalConfirmed` missing or false returns 400 `RENEWAL_NOT_CONFIRMED`, and in both cases the provider is not called. For these tests set the display fields through a test-only override of `PLAN_DISPLAY`.
- [ ] **Step 3:** Account deletion: tests that deleting an account with a subscription calls `cancelSubscription` first, and that if the provider throws, deletion stops with a plain message and the account stays. Implement in the `DELETE /api/auth/account` handler.
- [ ] **Step 4:** Account page: when billing is enabled, "Change plan" and "Manage billing" buttons. "Change plan" first shows a "Before you pay" panel with the plan's price, currency, tax, period and how to cancel from `PLAN_DISPLAY`, and a checkbox "I understand this renews every {period} until I cancel" that must be ticked before "Continue to payment" is enabled; that button sends `renewalConfirmed: true` to checkout and redirects to the returned `url`. "Manage billing" calls portal. With billing off the section is unchanged. Component test: the continue button is disabled until the box is ticked. Run the Task 2 step 3 checks and the desktop check. Expected: pass.
- [ ] **Step 5 (blocked on D-W5):** The real provider adapter, test-mode only, is not part of this plan. Record in the build log that it waits for the founder's provider choice and account.

### Task 7: Legal pages, terms acceptance, "Export my data" and a purge for deleted accounts

**Files:**
- Create: `src/client/legal/LegalPage.tsx`, `src/client/legal/terms.ts`, `privacy.ts`, `refunds.ts`, `reports.ts`, `complaints.ts` (each exports the draft text as data from `docs/legal/DRAFT-*.md`; `reports.ts` and `complaints.ts` are the two halves of `DRAFT-reports-and-complaints.md`), `src/server/account/purge.ts`, `scripts/purge-deleted.mjs`, `tests/integration/purge.test.ts`, `src/client/legal/AcceptTerms.tsx`, `src/server/account/export.ts`, `migrations/0008_binhi_terms.sql`, `e2e/legal.ts`
- Modify: `src/server/db/schema.ts` (users: `terms_accepted_at`, `terms_version`, both nullable), `migrations/meta/_journal.json`, `src/server/config.ts` (`BINHI_LEGAL_PUBLISHED` default false, `BINHI_TERMS_VERSION` default `"1"`), `src/server/app.ts` (me response gains `termsRequired`; `POST /api/account/terms`; `GET /api/account/export`), `src/server/ai/routes.ts` and `src/server/billing/routes.ts` (refuse with 403 `TERMS_REQUIRED` when `legalPublished` and the account has not accepted the current version), `src/client/auth/AuthScreens.tsx` (agreement checkbox on sign-up when legal is published), `src/client/main.tsx` (routes `/terms`, `/privacy`, `/refunds`, `/reports`, `/complaints`, `/terms/accept`; a footer with the five links shown only when legal is published), `src/server/config.ts` (also `BINHI_PURGE_AFTER_DAYS`, default unset which means no purge, and `BINHI_REPORT_ADDRESS`, `BINHI_COMPLAINTS_ADDRESS`, default unset), `src/client/dashboard/AccountPage.tsx` (export button), `tests/helpers.ts`, `tests/unit/migrations.test.ts`
- Test: `tests/integration/legal.test.ts`
- Added while building (Task 7, as step 4 asks): `src/server/legal-approved.ts`, `tests/unit/legal-text.test.ts`; also `src/server/account/terms.ts`, `src/client/legal/LegalFooter.tsx`, `src/client/legal/legal.css`, `src/client/dashboard/DataExportSection.tsx`, `tests/unit/legal-ui.test.ts`, `migrations/meta/0008_snapshot.json`, `docs/DATA_MODEL.md`; migration 0008 also adds `binhi_users.purged_at`

**Interfaces:**
- Produces: `GET /api/account/export` returns `application/json` with `{ exportedAt, account:{id,email,displayName,createdAt}, sites:[{id,name,slug,document,revision}], projects:[{id,kind,name,document}], brandKits:[...], templateFavorites:[...], mediaIndex:[{id,filename,byteSize,url}] }`. Media files are listed, not bundled; the page says so. `GET /api/auth/me` adds `termsRequired: boolean`.
- Rule: `termsRequired` is false whenever `BINHI_LEGAL_PUBLISHED` is false. When true, it is true for any account whose `terms_version` differs from `BINHI_TERMS_VERSION`, including Google and Apple accounts and accounts created before the pages existed.

- [ ] **Step 1:** Migration and schema (nullable columns need no compatibility marker; still run `npm run db:compat`). Config and `me` response. Tests: `POST /api/account/terms` creates no subscription row and makes no billing-provider call; legal off, `termsRequired` is false for everyone and AI and checkout are not blocked by terms; legal on, a new account and an old account both get `termsRequired` true until `POST /api/account/terms {version}` with the current version; a wrong version is refused with 400; bumping `BINHI_TERMS_VERSION` makes everyone required again; AI and checkout return 403 `TERMS_REQUIRED` until accepted.
- [ ] **Step 2:** Sign-up checkbox (only when legal is published) and the accept-now route that redirects signed-in users with `termsRequired` before the studio. Password sign-up with the box ticked records acceptance in the same request; Google and Apple sign-ins land on the accept-now route.
- [ ] **Step 3:** Export: integration test that the export contains the account's own sites, projects, brand kits and favourites and nothing of another user's; requires sign-in; is rate limited; contains no password hash. Implement `export.ts` with the existing services' list methods.
- [ ] **Step 4:** Legal pages render the drafts only when `BINHI_LEGAL_PUBLISHED` is true; otherwise the routes return the app's not-found page and no link appears. Create `src/server/legal-approved.ts` exporting `LEGAL_APPROVED_VERSION: string | null`, initially `null`. Startup refuses `BINHI_LEGAL_PUBLISHED=true` unless `LEGAL_APPROVED_VERSION` equals `BINHI_TERMS_VERSION`, so text can only go live through a commit that follows the founder's approval of the reviewed text. `tests/unit/legal-text.test.ts` fails if `LEGAL_APPROVED_VERSION` is not `null` while any of the five texts still contains a bracketed placeholder such as `[COMPANY LEGAL NAME]`. The reports and complaints pages show the configured addresses, and startup refuses `BINHI_LEGAL_PUBLISHED=true` when either address is unset. Add the new file and test to this task's file lists.
- [ ] **Step 5:** `e2e/legal.ts` and script `test:e2e:legal`: with the flag on and the approval check bypassed through `BINHI_LEGAL_TEST_BYPASS=1`, honoured only when `NODE_ENV` is `test`, sign up with the box ticked, see the pages, accept after a version bump, download the export. Run the Task 2 step 3 checks, `test:e2e:legal`, accessibility scans on the new pages, and the desktop check. Expected: pass.

- [ ] **Step 6:** Purge. `purgeDeletedAccounts(db, { olderThanDays: number, now?: Date }): Promise<{ accounts: number }>` in `purge.ts` removes, for accounts whose deletion is older than `olderThanDays`, every row and uploaded file that belongs to them, and `scripts/purge-deleted.mjs` runs it from `BINHI_PURGE_AFTER_DAYS` (does nothing when unset). Billing records are kept; which ones, and for how long, is counsel's call under D-W6, so the function takes them from a constant `KEEP_BILLING_RECORDS = true` until then. Tests with synthetic accounts: an account deleted 31 days ago is purged with `olderThanDays: 30` and one deleted 29 days ago is not; after the purge, a query over `information_schema.columns` for every column that references the users table finds no row for the purged account in any table except the kept billing tables (this fails if a future table is missed); another user's content is untouched; running it twice changes nothing the second time. The privacy draft's wording stays "marked deleted, not erased" until the founder runs it and a person has checked a real deletion.

### Task 8: Soft-launch checklist and flag visibility

**Files:**
- Create: `docs/WEB_SOFT_LAUNCH.md`
- Modify: `src/server/app.ts` (`/api/health` adds `ai`, `billing`, `plansEnforced`, `legalPublished` booleans), `scripts/smoke.mjs`, `tests/integration/auth.test.ts` or a new `tests/integration/health.test.ts`
- Added while building (Task 8, controller rulings): `/api/auth/me` also carries `plansEnforced`, and `src/client/api.ts`, `src/client/auth/AuthContext.tsx` and `src/client/dashboard/AccountPage.tsx` show "Plan and usage" only while it is true (`tests/unit/account-plan-gate.test.ts`, one assertion in `e2e/social-auth.ts`); `tests/unit/smoke-script.test.ts`; `tests/test-database.ts` and `tests/unit/test-database.test.ts` (no default test database address), `README.md`, `docs/TESTING.md`, `replit.md` (wording)

**Interfaces:**
- Produces: `/api/health` response `{ ok, service, version, env, signupEnabled, ai, billing, plansEnforced, legalPublished }`; the smoke script fails if any of the four new flags is true on a deployment it was told is "dark" (`--expect-dark`).

- [ ] **Step 1:** Test that all four flags are false by default and reflect the config. Implement. Run the full checks.
- [ ] **Step 2:** Write `docs/WEB_SOFT_LAUNCH.md`: the founder's steps in order (Replit secrets for the OpenAI key, the OpenAI monthly limit, provider account and keys after D-W5, `BINHI_PLANS_CUTOFF`, the production database snapshot and schema diff reading from `RELEASE_CHECKLIST_PHASE1.md`, publishing, `node scripts/smoke.mjs https://binhi.replit.app --expect-dark`), the remote journey, how to turn each flag on one at a time with what to check after each, how to turn them off again, and the measurement to take of the AI request time on Autoscale. Add the legal-side steps: fill and verify `docs/legal/DRAFT-subprocessors.md`; set `BINHI_REPORT_ADDRESS` and `BINHI_COMPLAINTS_ADDRESS` and send one test report and one test complaint to each; hold the practice run in `docs/legal/DRAFT-incident-runbook.md` and record the time; decide `BINHI_PURGE_AFTER_DAYS` and run the purge once on a copy of the database. State plainly which parts are verified only against fakes.
- [ ] **Step 3:** Commit. Final review: dispatch one fresh reviewer on the whole branch diff against `main` (security of the webhook and AI routes, migration safety, the legacy rule), fix Critical and Important findings, record the result in the build log.
