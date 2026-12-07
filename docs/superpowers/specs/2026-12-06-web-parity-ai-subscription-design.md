# BINHI Web (BINHI-WEB-001): desktop parity, server-side AI drafting, plans and subscriptions

Status: **DRAFT for founder approval. Nothing here is approved to build.** Written 2026-12-06 on the local branch `web/parity-ai-subs-001`, cut from `main` at `e95e560`. Nothing is pushed, merged or published. Publishing the web app is a Replit owner action and stays with the founder.

## 1. Intent

The founder's instructions, in order, in the Claude Code desktop session on 2026-12-06:

1. "Launch the web app first" (answer to: soft launch or public launch; the choice offered was readiness first).
2. "make sure everything on the desktop app is in the webapp as well".
3. "Include ai as well".
4. "Do the server key and let's make a tiered subscription plan".
5. "Draft everything needed".

Reading, for the founder to correct: bring what the desktop app 0.1.5 has into the web app; give the web app AI drafting that uses an OpenAI key held on the server; sell the web app in tiers with a subscription; and write the documents this needs. "Draft" means documents. No code is written until this design is approved.

Why, as far as the founder has said: the local-model route is out of reach on the machines at hand, the web app is already live, and a web app reaches people without an installer. The founder has not said who the first customers are or where they pay. Those are open questions in section 12.

## 2. Goals, non-goals, anti-goals

Goals:

- Everything the desktop 0.1.5 has that makes sense in a browser is also in the web app, on a branch cut from `main`, verified by tests.
- Signed-in web users can draft a design from one sentence, as on the desktop, with limits that protect the founder's bill.
- Accounts have a plan. Plans set limits. Paid plans are bought through a payment provider by subscription.
- The documents a paying public needs exist as drafts for a qualified person to review: terms, privacy, refunds, AI notice.

Non-goals:

- Porting what only makes sense on a PC: the local profile, local backups and restore, the installer, offline use, the Windows icon.
- Local models (FLUX.2 klein, Qwen3-VL). Shelved; see the decision record of 2026-12-06.
- Custom domains, ORIGIN billing, an enterprise plan, a mobile app, annual discounts, coupons, teams.
- Any change to the desktop app. 0.1.5 stays as accepted.

Anti-goals (a failure even if it technically works):

- A surprise bill: AI spend above what the founder chose.
- A paying customer losing content because a limit changed or a payment failed.
- Card data, API keys or secrets in the repository, logs or tests.
- Anyone charged before the legal pages exist and a qualified person has read them.

## 3. Constraints

- Standing rules stay: local commits only; no push, merge, publish or release by the assistant; no distribution; no testers invited or contacted; the OpenAI key is typed into Replit by the founder and never seen or pasted in chat; no real keys, cards or customer data in development or tests.
- `docs/ORIGIN_INTEGRATION.md` rule 1: ORIGIN owns billing. BINHI must keep working standalone; ORIGIN adapters are additive. This design therefore puts billing behind an adapter (section 7).
- Production schema changes arrive only through Replit Publish's schema diff. Migrations must be additive and keep the previous build working (`docs/RELEASE.md`, `RELEASE_CHECKLIST_PHASE1.md`).
- The web app already shares code with the desktop. Changes to shared code must keep the desktop test suites passing.
- Records list "BINHI Web" work as not authorised (`docs/desktop/DECISIONS.md`, "Not decided"). That register exists only on the desktop branches; `main` has no `docs/desktop`. The instructions above are the newer instruction. They are recorded as row `D-BINHI-WEB-001` in the register on `desktop/ai-draft-001` with the status "drafting authorised, building not approved", and this design asks the founder to confirm it (section 12, D-W1). Once the web work is approved, the register entry should be copied to wherever the web work is governed, since `main` has none.

## 4. Approaches considered

Delivery of the parity work:

| Way | Trade-off | Verdict |
|---|---|---|
| Merge the desktop branch into `main` | One step, but pulls in 70 commits, the Electron code and the desktop's tests, and merging is not authorised | No |
| New branch from `main`, take only the shared parts | Small, reviewable, each part tested alone | **Chosen** |
| Rewrite the features for web | Slow and invites drift | No |

AI key:

| Way | Trade-off | Verdict |
|---|---|---|
| Server key (founder's) | Simple for users; the founder pays and must limit abuse | **Chosen by the founder** |
| Each user's own key | No cost to the founder; the database would hold other people's keys | No |
| Both | Most code | Later, if wanted |

Billing:

| Way | Trade-off | Verdict |
|---|---|---|
| Plans and limits inside BINHI, payments through a provider adapter | Fits the ORIGIN rule; works standalone; ORIGIN can replace the adapter | **Proposed** |
| Leave billing entirely to ORIGIN | Respects the rule fully; ORIGIN billing does not exist yet, so nothing can be sold | Not now |
| Payment links only, no plan logic in BINHI | Fastest; no way to enforce limits from payment state | No |

## 5. What the desktop has, and what happens to it

| Desktop item | On the web today | Action | Source on the desktop branch |
|---|---|---|---|
| Upload file-name fix (finding S7) and `@fastify/static` 10.1.7 | **Missing**: `main` still has the old `safeFilename` | Bring over first, as a security fix | commit `36baa7f` |
| New crystal mark and "binhi." wordmark | Missing (live site shows the old green check) | Bring over: headers, sign-in and sign-up, favicon | commit `c8822d4` |
| Studio screen changes (about 250 lines in 15 files) | Partly | Take the ones not tied to the desktop; check each for `isDesktopApp` gating | `src/client/studio/*`, `templates/TemplatesPage.tsx`, `styles/app.css`, `dashboard/AccountPage.tsx` |
| Guided tutorial | Missing; the engine returns nothing unless running in the desktop | Bring over; reword steps that mention desktop-only features; store progress in the browser | `src/client/onboarding/*`, work item BINHI-ONBOARD-001 |
| AI drafting | Missing | New on the server (section 6), reusing the rules in `src/core/ai/` | work item BINHI-AI-001 |
| Backups page, local profile, installer, offline use | Not applicable | Not ported | `src/client/desktop/BackupsPage.tsx`, `LocalProfileGate.tsx` |
| Project package export and import | Missing | Optional, later | `docs/desktop/PROJECT_PACKAGE_FORMAT.md` |
| "Export my data" | Missing | New small page; needed for the privacy draft | new |
| Template Library, Design Studio, Photo Editor, Image Compressor, Brand Kits, Asset Library, website builder, publishing, Google and Apple sign-in | Present | Nothing | already in `main` |

The web app also has what the desktop hides: website publishing, Google and Apple sign-in. Those stay.

**Pinned source.** "Desktop 0.1.5" means application commit `4334cc61618a8eabc27a15d7718b55b50606dc3c` on `desktop/ai-draft-001`. Everything is ported from the files as they are at that commit: `src/core/ai/`, `src/client/onboarding/*`, the studio changes, the logo and the security fix. `desktop/ai-draft-001` descends from the 0.1.4 candidate, so the tutorial and the new logo are already in it. The later commits on that branch change only documentation and test tooling. If the pinned rules change (the 0.1.5 acceptance still lists draft cost and quality as open), the web copy is not edited alone: the change goes through a new desktop candidate first, so the two do not drift.

## 6. Web AI drafting

Reuses `src/core/ai/draft.ts` (choosing a design, repair rules, number and colour checks) and `notice.ts`. The desktop's `src/desktop/ai/openai.ts` and `draft-flow.ts` depend on Electron and are re-implemented on the server, not copied.

Flow, one draft:

1. Signed-in user types a sentence of up to 500 characters on Home and presses **Draft with AI**. A consent line says the sentence is sent to OpenAI through BINHI's server and is not stored by BINHI.
2. `POST /api/ai/drafts` with the CSRF header, as every write.
3. The server checks, in order: feature on, signed in, sentence valid, the account's remaining allowance, the global daily cap. It reserves one draft in the database before any outside call, in one atomic statement so two server processes cannot both pass at the limit.
4. The server calls the OpenAI Responses API twice, model `gpt-6-luna`, `store: false`, 60 seconds each, no retry, as the desktop does. The key comes from a deployment secret.
5. The result is checked by the same rules as the desktop and saved as an ordinary design project in the user's account, through the existing project service.
6. The response is the new project id and the allowance left. Failures return a plain message and still count if OpenAI was called.

Cancel: the browser aborts the request; the server aborts both fetches. OpenAI may still bill what was done.

Not stored: the sentence and the answers. Stored per draft: account id, UTC day, time, outcome, token counts, project id.

Controls (all in the server environment, none in code): `BINHI_AI_ENABLED` (default off), `BINHI_OPENAI_API_KEY`, and two daily caps shared by all accounts, counted in UTC days: `BINHI_AI_FREE_DAILY` (drafts by Free and grandfathered accounts together, default 100, proposed) and `BINHI_AI_PAID_DAILY` (drafts by Plus and Pro accounts together, default 300, proposed). Two separate counters mean free sign-ups cannot use up what paying customers need. The reservation statement checks the account's own allowance and then the cap of its group. The founder also sets a hard monthly limit on the OpenAI account, the real backstop. The per-plan allowance is in section 7. When a cap is reached the user sees the "service limit" text in `DRAFT-ai-notice.md`; a paid user who meets the paid cap sees a distinct message that names the problem as ours, not theirs.

Latency and platform: the two real desktop drafts took 5.4 s and 4.3 s from Send to project, so a synchronous request is expected to last 4 to 8 seconds. On the web each OpenAI call has a 30 second timeout, and the whole request is cut at 70 seconds. A synchronous `POST /api/ai/drafts` is accepted for the first version. The behaviour of the Replit Autoscale proxy on slow requests is **not verified**; the P8 smoke test measures it. If the platform cuts requests short, the fallback is start-then-poll with a job row in the database, which would change the cancel and allowance flow and is a new design step, not a patch.

Client: the desktop's AI screen calls a bridge; the web calls HTTP. A small `aiClient` interface gets two implementations, so the Home prompt box and the draft screen are shared. The web AI page shows the plan and drafts left today and has no key entry.

Open sign-up means free accounts are cheap to make. Per-account limits alone do not cap spend, so the daily caps and the OpenAI limit are required, not optional. Email verification does not exist, and the repository has no mail-sending code or provider. Whether it must exist before billing goes live is the founder's choice, D-W9. Billing can be built and tested without it; turning real billing on in production waits for D-W9.

## 7. Plans, entitlements and billing

Plan definitions live in code, in one file, so they are reviewed like code:

| Limit | Today, same for all | Free | Plus | Pro |
|---|---|---|---|---|
| AI drafts per account per UTC day | none | 5 | 30 | 100 |
| Websites | 50 | 3 | 10 | 50 |
| Design and photo projects | 500 | 50 | 250 | 500 |
| Media per website | 200 MB, 500 files | 50 MB | 200 MB | 200 MB |
| Price per month | n/a | 0 | **founder** | **founder** |

All numbers except "today" are the assistant's sketch. The founder sets tier names, limits and prices.

Rules:

- Limits apply to **creating** things. Nothing is deleted or hidden when a plan ends or a limit shrinks. Over-limit content stays viewable, editable and exportable.
- The existing constants `MAX_SITES_PER_USER`, `MAX_PROJECTS_PER_OWNER` and the media limits become lookups through `getEntitlements(userId)`.
- **A fourth plan, `legacy`**, has today's limits (50 websites, 500 projects, 200 MB and 500 files per website) and 5 AI drafts a day. It is for grandfathering. An account with no subscription row is `legacy` if it was created before the cutoff time in `BINHI_PLANS_CUTOFF` (set by the founder when plans go live) and `free` otherwise. No schema change marks it: the account's existing `created_at` is compared with the cutoff. If a paid plan ends, a grandfathered account returns to `legacy`, never to something worse than it had; any other account returns to `free`.
- **`BINHI_PLANS_ENFORCED`, default off.** While it is off, every account gets the limits of `legacy`, whatever its plan or age, so shipping P4 changes nothing for anyone. Free-plan limits apply only after the founder turns it on, which should be after checkout works.
- `getEntitlements` reads the account's subscription row. Status `active` gives that plan. `past_due` keeps the plan until 7 days after `past_due_since`, then the account returns as above. Any other status returns as above.
- Billing is **monthly only** at first and has **no free trials**, so `createCheckout` takes no interval and `trialing` is not a status the app accepts. Annual pricing and trials are later changes to the interface. When a customer changes plan in the provider's portal, the app follows the plan the provider reports as current: an upgrade shows at once and a downgrade shows at the end of the paid period, which is the provider's own behaviour. The adapter reports "plan X, status, period end", not the provider's mechanics.

Billing adapter, one interface, several implementations:

- `createCheckout(userId, plan)` returns a provider-hosted payment page address. Checkout is refused for an account that has not accepted the current terms (section 9).
- `createPortal(userId)` returns the provider's page to change card or cancel.
- `handleWebhook(rawBody, headers)` verifies the signature and returns normalised events: subscription started, changed, payment failed, cancelled.
- A `FakeProvider` for all tests and development. The real provider adapter is written after the founder picks a provider (D-W5) and creates the account.

Plan state changes only on a verified webhook, never on the browser returning from checkout. Webhook events are stored by provider event id so a repeat does nothing. BINHI stores no card data; the provider hosts payment pages. Prices and provider price ids are configuration.

Cancel flow: from the account page, through the provider's portal; the plan lasts to the end of the paid period. Deleting an account cancels its subscription at the provider first; if that fails, deletion stops and says so.

Cost worksheet for the founder. From the two real drafts: roughly 2,770 input tokens and 190 output tokens per draft. Cost of one draft is 2,770 times the input price per token plus 190 times the output price per token, from the OpenAI price page for `gpt-6-luna`. Monthly AI cost at full use is allowance per day times 30 times cost of one draft. A paid plan's price must exceed that, plus the provider's fee and tax. The cost in money of a draft has not been measured.

## 8. Data model (additive migration `0002`)

- `binhi_subscriptions`: user id (unique), plan, status, provider, provider customer id, provider subscription id, current period end, cancel at period end, `past_due_since` (set when the status first becomes past due and kept on repeated failures, cleared on payment), `last_event_at` (time of the newest provider event applied, so older events that arrive late are ignored), updated at.
- `binhi_billing_events`: provider event id (unique), type, received at, processed at. No card data, no raw bodies.
- `binhi_ai_usage`: id, user id, UTC day, created at, outcome, input tokens, output tokens, project id. A count by user and day gives the allowance used.
- `binhi_users`: add `terms_accepted_at` and `terms_version`, nullable, filled at sign-up once the legal pages exist.

Nothing is dropped or renamed. `npm run db:compat` and the old-build integration suite run against the migrated database, as in `RELEASE_CHECKLIST_PHASE1.md` section 2.

## 9. Legal pages (drafts in `docs/legal/`)

`DRAFT-terms.md`, `DRAFT-privacy.md`, `DRAFT-refunds.md`, `DRAFT-ai-notice.md`, `DRAFT-reports-and-complaints.md` (a route to report published content, and to complain), and two internal drafts that never go in the app: `DRAFT-incident-runbook.md` and `DRAFT-subprocessors.md`. After an independent legal pack arrived on 2026-12-06 the drafts were revised and the comparison recorded in `REVIEW-independent-pack-v0.2.md`; that pack is an unapproved draft and does not satisfy D-W6. They use placeholders for the company name, country, contact address, payment provider and anything the code cannot tell. They are not legal advice and have not been read by a lawyer. The first three, plus `/reports` and `/complaints`, go into the app as pages `/terms`, `/privacy`, `/refunds`, `/reports`, `/complaints` only after a qualified person has read them and the founder approves the text. Sign-up then shows an agreement line and records `terms_accepted_at` and `terms_version`. Accounts made before the pages exist, and accounts made through Google or Apple, have no acceptance. They get an accept-now step at their next sign-in. Checkout and the AI feature are refused until the account has accepted the current `terms_version`; changing the version asks everyone again. Because of this, the real billing adapter cannot go live before the legal pages are in the app (P7 before P6 goes live).

## 10. Security and privacy

- Secrets (`BINHI_OPENAI_API_KEY`, provider keys, webhook secret) are read from the environment, are never logged, never returned to the page and never in the repository. Startup refuses to enable AI or billing without them.
- Webhooks: raw body signature check, timestamp tolerance, idempotent by event id, rate limited, no session needed.
- The AI route is authenticated, CSRF protected, size limited and uses the atomic allowance reservation. Errors from OpenAI are mapped to plain messages without echoing the response.
- Rate limiting that must hold across processes is database-backed. The existing in-memory limiter stays for its current uses and is not relied on for money.
- Logs for AI and billing hold counts, ids and outcomes, never sentences, answers, emails in billing lines or provider payloads.
- Account deletion keeps working and extends to subscriptions and usage rows (billing records that the law requires are kept; retention is a legal question, D-W6). Deletion only marks content deleted today. A purge job, off until the founder sets `BINHI_PURGE_AFTER_DAYS`, is added in P7, and the privacy text does not say "erased" until it has been run and checked.
- Checkout shows price, currency, tax, renewal and cancellation and needs a separate renewal confirmation. Accepting the terms never starts a payment.

## 11. Order, verification and rollout

Each part is its own commit on the branch, with its own tests, run on that commit and never reused for a later one.

| Part | What | Checks |
|---|---|---|
| P1 | Upload fix S7 and `@fastify/static` 10.1.7 | unit, PostgreSQL suite, desktop database suite, upload tests |
| P2 | New logo and the shared studio changes | typecheck, unit, web journeys, accessibility scans |
| P3 | Tutorial on the web | tutorial suite adapted to the web, accessibility scans |
| P4 | Plans and entitlements, no payments | unit, PostgreSQL suite, limit tests, old-build compatibility |
| P5 | AI drafting on the server | journey against a fake OpenAI service, allowance race tests, cancel tests |
| P6 | Billing adapter, fake provider, then the real provider adapter in test mode | webhook tests (signature, repeat, order), plan change tests; the real adapter only after the founder has an account and test keys |
| P7 | Legal pages in the app, sign-up agreement, "Export my data" | journeys, accessibility scans |
| P8 | Soft-launch checklist and a remote smoke test plan | the founder runs the publish and the remote checks |

Dependencies: P5 and P6 use P4. The real billing adapter in P6 cannot go live before P7, because checkout needs accepted terms. Real billing in production also waits for D-W9.

Keeping the desktop working: `main` has no desktop code, so the web branch cannot run the desktop suites itself. After each part that touches shared code (P1, P2, P3, P4), its diff is applied to a throwaway local worktree of `desktop/ai-draft-001` and the desktop checks run there (unit, desktop database suite, the desktop and Phase 3 journeys, accessibility scans). The result is recorded with the web commit it was run against and is not reused for a later commit.

Flags: AI and billing ship off, plans ship not enforced (`BINHI_PLANS_ENFORCED`, section 7). Turning any on is the founder's step in Replit. Automated accessibility scans are not a WCAG conformance claim.

Founder's steps, none of which the assistant can or will do: create the payment provider account; put the provider keys and webhook secret and the OpenAI key into Replit secrets; set the OpenAI monthly limit; have the legal drafts reviewed; take the production database snapshot; read and approve the Replit schema diff; publish; run or approve the remote checks.

## 12. Decisions required (yes or no unless stated)

| ID | Decision | Recommendation |
|---|---|---|
| D-W1 | Record the 2026-12-06 instructions as authorising BINHI Web work on the local branch `web/parity-ai-subs-001` (drafting now; building after D-W2 to D-W4) | Yes |
| D-W2 | Approve server-side AI drafting with the founder's key, flag off by default, limits as in section 6 | Yes |
| D-W3 | Approve plans and entitlements in BINHI with billing behind an adapter, respecting the ORIGIN rule | Yes |
| D-W4 | Tier names, limits and prices (founder fills in section 7) | Founder |
| D-W5 | Payment provider, country and currency of customers | Founder |
| D-W6 | A qualified person reviews the legal drafts, including billing records retention and tax, before anyone is charged | Yes |
| D-W7 | Existing accounts become `legacy` (today's limits, 5 drafts a day) and never fall below it | Yes |
| D-W8 | 7-day grace from the first failed payment, then back to `legacy` or `free` | Yes |
| D-W9 | Require email verification before real billing is turned on. It needs a mail provider and probably password reset, neither of which exists | Founder |
| D-W10 | Monthly billing only and no free trials at first | Yes |

Left to the builder: file layout, test names, exact error wording, the migration file's final name, the webhook route path.

## 12a. Calls the assistant made after a fresh reviewer read this design

The reviewer's seven questions were settled as follows. The founder can overturn any of them.

| Question | Call | Where |
|---|---|---|
| How are existing accounts told apart from new ones | Fourth plan `legacy`, chosen by an account-created-before-cutoff test; plans not enforced until the founder says | section 7 |
| What if the daily AI cap is reached | Two caps, one for Free and grandfathered accounts and one for paid accounts, so free sign-ups cannot lock out customers | section 6 |
| Terms acceptance for existing and social accounts | Accept-now step; checkout and AI refused until accepted; version change asks again | section 9 |
| Is email verification a dependency | Not for building; the founder decides whether it gates real billing (D-W9) | sections 6, 12 |
| Billing semantics | Monthly only, no trials, follow the provider's current plan, grace counted from the first failure | sections 7, 8 |
| Synchronous AI request on Autoscale | Accepted for the first version, 30 seconds per call and 70 overall; the proxy's behaviour is measured in P8; start-then-poll is the fallback | section 6 |
| Which source is "desktop 0.1.5" | Commit `4334cc6`; desktop checks run in a throwaway desktop worktree | sections 5, 11 |

The numbers in the two daily caps are proposals and belong to D-W4.

## 13. Not verified

- The cost of a draft in money; the price of `gpt-6-luna`.
- That the shared studio changes apply cleanly to `main` without the desktop-gated parts; checked during P2.
- Retention periods in the legal drafts; the code marks deleted content as deleted and no purge schedule was found.
- Every legal statement in the independent pack, including the dates it quotes; the company's country, which decides which laws and which pack assumptions apply (D-W5).
- Any provider's behaviour; no provider is chosen.
- The live web app's current build, beyond what a visitor sees.
