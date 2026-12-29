# BINHI Web: soft-launch checklist

This work is merged into `main` (PRs #19 to #23) but is **not published** and nothing here has been turned on. A read-only check on 2026-12-29 found that the live app at https://binhi.replit.app is an older build: `/api/ai/status`, `/api/billing/status`, `/api/legal/terms` and `/api/diag/wait` all answer 404 there, and `/api/health` lacks the flag report described below. The Replit workspace code is also the old build (last updated 2026-10-26). This file is for the founder. It lists what must be decided first, what to do in order, how to turn each feature on one at a time, how to turn it off again, and what has and has not been tested.

All four flags ship off: `BINHI_AI_ENABLED`, `BINHI_BILLING_ENABLED`, `BINHI_PLANS_ENFORCED`, `BINHI_LEGAL_PUBLISHED`. With all four off, nothing changes for people who use BINHI today. `/api/health` now reports whether each one is on, so you can check from outside.

## Status snapshot, 2026-12-29

Observed on `main` at `eb00001` (merge of PR #23). Local results are from a cloud container with a disposable PostgreSQL 16, not the PostgreSQL 14 named elsewhere in this file, and not from GitHub Actions.

| Item | State | How it was observed |
|---|---|---|
| Code on `main` | PRs #19 to #23 merged | GitHub |
| Published app | Older build; none of the code above is live | Read-only requests to the live site and a read-only listing of the Replit workspace |
| GitHub Actions on `main` | Both jobs failed to start: "your account is locked due to a billing issue". This is not a test result | GitHub check run annotation on `eb00001` |
| Typecheck, unit and integration tests | 977 of 977 pass | Local run on `eb00001` |
| Website journey, studio journey | 15 steps and 23 checks pass | Local run on `eb00001` |
| Migrations | `0009` (email verified) and `0010` (project versions) are additive. Which migrations production already has is not verified | Local rehearsal on a disposable database with synthetic data |
| Flags `BINHI_AI_ENABLED`, `BINHI_BILLING_ENABLED`, `BINHI_PLANS_ENFORCED`, `BINHI_LEGAL_PUBLISHED` | All default off in code | `.env.example`, `src/server/config.ts` |
| Payments, AI, legal pages, timing check | Not turned on anywhere; no real provider has been connected | No evidence of any |

Publishing applies the migrations the production database does not yet have. Back up the production database before Publish; section 3 does not list this step yet.

## 1. Launch blockers

These are yours to resolve. Until they are, nobody is charged and AI stays off in production.

**(a) AI consent wording. Founder-approved 2026-12-07; counsel review still open.**
- The consent line beside "Draft with AI" and on the AI page is now `AI_CONSENT` in `src/core/ai/notice.ts`: "Draft with AI sends your description to OpenAI through BINHI's server. BINHI doesn't keep your description, and the draft is saved as a new project in your account. OpenAI may keep the request for up to 30 days to check for abuse and doesn't use it to train its models. Don't include passwords or other people's personal details. Check every fact, name, date and price in the draft."
- The founder approved this wording. What is still needed: a qualified person reviews it, and someone checks OpenAI's data controls page on the day of launch and the BINHI OpenAI account's own data controls (the 30 days and "no training" come from OpenAI's API data controls page, read 2026-12-07).
- The banner on a drafted design keeps the short `DRAFT_NOTICE` ("Drafted by AI. Check every fact, name, date and price.").
- In production the app refuses to start when `BINHI_AI_ENABLED` is true and `BINHI_LEGAL_PUBLISHED` is not true. **AI must not be turned on in production before the review is done.**

**(b) Decisions and reviews only you can make. Decided 2026-12-12 except the review itself.**
- D-W4, decided: keep Free, Plus and Pro with the limits as built. Plus US$9 and Pro US$24 a month. `PLAN_DISPLAY` in `src/core/plans.ts` now holds these, with tax added at checkout. They are shown only while billing is on.
- D-W5, decided: Paddle as merchant of record; sold worldwide, priced in US dollars. The legal drafts now name Paddle. The tax line assumes prices exclude tax (Paddle adds it at checkout): the Paddle account's tax setting must match.
- D-W9, decided: no payment without a verified email. Checkout answers 403 `EMAIL_NOT_VERIFIED` and the account page shows no "Change plan" until `binhi_users.email_verified_at` is set. It is set for accounts made with Google or Apple, and when a Google or Apple sign-in with the account's own verified email is linked (migration `0009` also marks existing accounts like that). **A password-only account cannot verify yet: there is no mail code.** Sending a verification email needs an email sender to be chosen and built.
- D-W6, decided: an online legal-review service reads the legal drafts, including how long billing records are kept, tax, the Paddle reseller wording and the "How to cancel" text (e). After that you set `LEGAL_APPROVED_VERSION` in `src/server/legal-approved.ts`, by a commit. It is `null` today. With it `null` the app refuses to start when `BINHI_LEGAL_PUBLISHED` is true.

**(c) The real billing adapter does not exist.**
- Only a fake provider exists. The setting `BINHI_BILLING_PROVIDER=fake` is refused in production, so billing cannot be turned on in production until the real adapter is built.
- That task must also add:
  - provider-side idempotency per customer, so two checkouts started at the same moment cannot both create a subscription;
  - no "Change plan" button while `?billing=success` is in the address;
  - treating any status that is not canceled as a live subscription.

**(d) Replit proxy timing.**
- One AI draft is expected to take somewhere between 4 and 70 seconds. BINHI's own limits are 30 seconds per call to OpenAI and 70 seconds per request.
- Nobody has measured whether Replit's Autoscale proxy cuts a long request earlier. See section 6 and measure it before AI is on for anyone.
- Decided 2026-12-12: measure it with a timing check. The check is built: `GET /api/diag/wait` (`src/server/diag/timing.ts`) and `npm run measure:proxy-timing`. It is off unless the secret `BINHI_TIMING_CHECK_TOKEN` is set. Publishing it and setting the secret both need the founder's go-ahead.

**(e) "How to cancel" copy. Goes to the legal review (D-W6), decided 2026-12-12.** The text on the account page ("Choose Manage billing on this page at any time. Cancelling stops future renewals.") has not been reviewed by anyone.

**(f) Purge and the legal drafts.**
- The purge has never run on real data. The privacy draft says "marked deleted, not erased" and must keep saying it until you have run the purge and a person has checked a real deletion.
- Done 2026-12-07 (factual corrections, wording still for counsel): `DRAFT-terms.md` section 7 and `DRAFT-privacy.md` section 7, and their server copies in `src/server/legal/`, now say that "Export my data" on the account page downloads the account details, websites, projects, brand kits and template favourites, with media files listed, not included. The `DRAFT-subprocessors.md` OpenAI row now says the server route is built. Tell counsel these sentences changed.
- Still for counsel: `DRAFT-privacy.md` sections 2 and 3 say BINHI does not keep "the answer" from OpenAI. The raw answer is not stored, but the design made from it is saved as a project in the person's account. The wording should say that.

**(g) Rerun the whole end-to-end set on the exact release commit.** Several results in `docs/WEB_BUILD_LOG.md` are on older commits. Task 8's results are on one commit (named in the log); the release commit will be a later one.

**(h) The website-editor keyboard test failed sometimes. Fixed 2026-12-07, confirm on the release commit.**
- Cause, now shown by a fix and not only by instrumented runs: operations that create elements minted new random ids on the editor and again on the server. An edit to a just-inserted element reached the server with the editor's id, the server answered 422, and the editor reloaded without the edit.
- Fix: every operation now reports the ids it minted (`mintedIds`), the editor sends them with the operation, and the server mints exactly those, after checking each has the right prefix, is unused in the document and that the count matches. An operation without `mintedIds` still mints random ids, so older clients keep working.
- `e2e/run.ts` now also checks that the keyboard edit is saved on the server, not only drawn on the canvas. Under CPU load in a cloud session that check failed 15 of 15 runs on the old code and passed 15 of 15 with the fix. Numbers are in `docs/WEB_BUILD_LOG.md`, section "Launch blocker fixes (2026-12-07)".
- Still open: the one `ERR_CONNECTION_FAILED` failure (never reproduced) and whether the desktop app, which shares `src/core`, needs the editor side of the fix. The desktop was not checked.

## 2. What was tested, and what was not

Tested, on a developer PC, with PostgreSQL 14: the server rules, the screens, the flags, the migrations, the legal pages, the export, the purge on synthetic accounts, and the browser journeys listed in `docs/WEB_BUILD_LOG.md`.

**Verified only against fakes. Nothing below has been checked against the real thing.**

| Part | What was used instead | Not verified |
|---|---|---|
| Billing | A built-in fake provider (`FakeProvider`). Events are signed with a fixed test secret that sits in the shipped source (`src/server/billing/fake.ts`). That is harmless only because the fake provider is refused in production. | Any real payment provider: checkout page, portal, signatures, retries, refunds, tax, real webhook shapes. No real card, key or customer exists in this work. |
| AI drafting | A fake OpenAI service on the same machine (loopback), and a marker key. | The real OpenAI API: real answers, real errors, real limits, real cost, the model name `gpt-6-luna`, `store: false` being honoured. No real OpenAI call was made. |
| Hosting | The app run locally. | Replit Autoscale: the proxy time limit, several instances sharing one database, secrets and publishing steps. |
| Purge | Synthetic accounts in a throwaway database. | A real deletion on real data, and a person checking the result. |
| Database upgrade | A disposable database built from the migrations, plus a throwaway database with sample rows. | The production database. The schema diff Replit shows you at Publish. |
| Legal pages | Placeholder-filled drafts, shown only with a test-only bypass. | Anything a lawyer has read. The drafts are not legal advice. |
| Remote journey | Not run against any live site in this work. | `npm run test:e2e:remote` against `https://binhi.replit.app` with the new build. |

The smoke script `scripts/smoke.mjs` was edited and tested only against a stub server on this machine. Nothing was run against `https://binhi.replit.app`.

## 3. Before you publish, in order

1. **Database snapshot.** In Replit, take a snapshot or restore point of the production database. If there is no snapshot feature, make a read-only `pg_dump` kept outside the repository. Write down the time. This is step 1.1 of `docs/RELEASE_CHECKLIST_PHASE1.md`.
2. **Read the schema diff.** Replit Publish shows a development-to-production schema diff. Production never runs migrations itself. If production already has migrations 0000 to 0004, the diff should list only this, from migrations 0005 to 0008:
   - three new tables: `binhi_subscriptions`, `binhi_ai_usage`, `binhi_billing_events`, with their indexes and foreign keys;
   - three new empty columns on `binhi_users`: `terms_accepted_at`, `terms_version`, `purged_at`.
   If production is behind, expect earlier migrations too, from the first one it lacks. Stop and read them before you go on.
   If the diff shows a drop, a rename or a changed column, stop. This is step 2.2 of the Phase 1 checklist. Running the old build on the new schema was checked for migration 0001 (see the Phase 1 checklist) and, on 2026-12-07, for 0005 to 0008: the old build `e95e560` (the merge base with `main`) ran its own `npm test` against a fresh disposable database migrated to 0008 with this branch's migrations at commit `9d97a4d`, and all 312 tests in 31 files passed. That was a developer PC with PostgreSQL 14, not the production database. Details are in `docs/WEB_BUILD_LOG.md`.
3. **Secrets in Replit.** Keep all four flags unset or `false`. You can add the secrets now. They do nothing while their flag is off.
   - `BINHI_OPENAI_API_KEY`: the key. Use a separate OpenAI project made only for BINHI. Never put it in a file or a chat.
   - **OpenAI monthly limit.** In that OpenAI project set a hard monthly spending limit you can afford to lose. This is required. The daily caps count drafts, not money, and sign-up is open.
   - `BINHI_PLANS_CUTOFF`: not yet. Set it when you turn plans on (section 4.4).
   - Never set `BINHI_AI_ENDPOINT` in production. It is for the local test fake only, and the app refuses to start in production when it is set.
   - Payment provider keys: not possible until D-W5 is answered and the adapter exists.
4. **Publish.** Publish from Replit as in step 3 of the Phase 1 checklist. Approve the schema diff from step 2.
5. **Smoke test, dark.** From a computer with this repository, run:

   ```
   node scripts/smoke.mjs https://binhi.replit.app --expect-dark
   ```

   All checks must pass, including "deployment is dark: ai, billing, plansEnforced and legalPublished are all false". The first line shows the four flags. If the answer says it does not report the flags, the new build is not the one running.
6. **Remote journey.** Run `BINHI_E2E_BASE=https://binhi.replit.app npm run test:e2e:remote`. It makes its own account and deletes it. Sign-ups must be on. Record the result. It has not been run against a live site with this build.
7. **Look at it yourself.** Sign in with a throwaway account. Check the studio, a photo project, a design, a website, and that "Your account" shows no plan or billing section. Delete the account at the end.

## 4. Turning on one feature at a time

Rules for every flag:
- Change one flag, publish, check, and wait before the next one.
- After every change run `curl https://binhi.replit.app/api/health`. The flag you changed must read `true` and the other three must be as you expect.
- A wrong setting makes the app refuse to start. That shows as a failed deployment, not a half-on feature. Read the message in the deployment log. It says which setting is wrong and never prints a secret.
- Check in Replit how a changed secret reaches the deployment (a new publish is the usual way). The `/api/health` answer is the proof that it did.

Order: legal, AI, billing, plans last (design spec, section 7: Free-plan limits apply only after checkout works).
- Legal comes first. In production AI cannot start without it, and checkout is refused until terms are accepted.
- Plans come last because turning them on moves every account created at or after the cutoff to the Free plan. Those people need a working way to pay before that happens.

### 4.1 Legal pages (`BINHI_LEGAL_PUBLISHED`)

Needs, first:
- qualified review and your approval of the texts (blocker b);
- a commit that sets `LEGAL_APPROVED_VERSION` equal to `BINHI_TERMS_VERSION` (default `"1"`) and removes the placeholders. A test fails if the approved version is set while a placeholder such as `[COMPANY LEGAL NAME]` is still in a text;
- the two addresses below set as secrets.

Then set `BINHI_LEGAL_PUBLISHED=true`. After publishing, check:
- `/terms`, `/privacy`, `/refunds`, `/reports`, `/complaints` open without signing in, and the footer links appear;
- the sign-up form has the agreement box and refuses without it;
- an existing account is sent to the accept-now page before the studio, and can still reach `/account`, export and delete;
- "Your data" on the account page downloads a JSON file;
- the reports and complaints pages show the right addresses.

Changing `BINHI_TERMS_VERSION` later asks everyone to accept again.

### 4.2 AI drafting (`BINHI_AI_ENABLED`)

Do not start until the legal pages are on (4.1), blockers (a) and (d) are done, and the OpenAI monthly limit is set.
- Set `BINHI_AI_ENABLED=true`. The key must be set, or the app refuses to start.
- In production the app also refuses to start if `BINHI_LEGAL_PUBLISHED` is not true, or if `BINHI_AI_ENDPOINT` is set. The deployment log names the setting.
- An account that has not accepted the current terms is refused AI until it does.
- Daily caps: `BINHI_AI_FREE_DAILY` (default 100) and `BINHI_AI_PAID_DAILY` (default 300), shared by all accounts in each group, counted by UTC day. These are proposals (D-W4).

Check after publishing:
- `/api/health` shows `ai` and `legalPublished` both `true`;
- Home shows the drafting box, the consent line and the allowance;
- one draft with a throwaway account makes a design under Projects;
- the OpenAI dashboard shows that one call and its cost. Compare it with your monthly limit;
- an account can draft 5 times a day, then gets a plain message. Plans are not on yet, so every account has the "Current plan" allowance of 5;
- take the timing in section 6.

### 4.3 Billing (`BINHI_BILLING_ENABLED`)

Not possible in production yet (blocker c). When the real adapter exists, also needed: the legal review (D-W6) and the legal pages already on (checkout is refused until terms are accepted), and a way for password-only accounts to verify their email (D-W9; today only Google and Apple accounts can). Prices, currency, tax text and period are already set in `PLAN_DISPLAY` in `src/core/plans.ts` (D-W4, D-W5, decided 2026-12-12). If any of those fields is ever empty the "Before you pay" panel offers no payment. Test with the provider's test mode and a test card first. Never use a real card for a test.

Check after publishing:
- `/api/health` shows `billing` `true`;
- the account page shows the billing section, and a throwaway account can reach the provider's test checkout and return;
- the subscription is recorded only after the provider's webhook arrives, not when the browser comes back.

While plans are not enforced, every account has the old limits, paying or not. A paid plan's larger numbers (for example 30 or 100 AI drafts a day) apply only once plans are on (4.4). Say so to anyone who pays before then.

### 4.4 Plan limits (`BINHI_PLANS_ENFORCED`), last

Do not start until billing works in production (4.3): a person can pay, the subscription is recorded on their account from the provider's webhook, and they can reach the provider's page to cancel.

What turning plans on does, in plain terms:
- **Accounts created at or after the cutoff move to the Free plan at once**, unless they pay: 3 websites, 50 design and photo projects, 50 MB per website, 5 AI drafts a day. If such an account already has more than that, nothing is deleted or hidden. It can still open, edit, save and export everything, but it cannot create more until it is under the limit or pays.
- Accounts created before the cutoff keep the old limits ("Current plan"): 50 websites, 500 projects, 200 MB and 500 files per website, 5 AI drafts a day. If such an account pays, each of its limits is the larger of the paid plan's number and the old one, so paying never lowers anything.
- A paying account of any age gets its paid plan while the subscription is active, and for 7 days after a failed payment.

Set `BINHI_PLANS_CUTOFF` and `BINHI_PLANS_ENFORCED=true` together. Enforcement without a cutoff stops the app starting.
- The cutoff is an ISO date, for example `2027-01-01T00:00:00Z`. Accounts created before it keep the old limits. Accounts created at or after it are Free.
- Set the first cutoff at or after the moment you turn enforcement on. A cutoff in the past turns every account made since then into Free at once.
- Pick it once. Do not move it earlier afterwards: accounts made between the two dates would drop from the old limits to Free.
- Limits are counted before a new item is saved. Two requests from the same account at the same moment can both pass the count, so an account can end up one item over a limit. Nothing breaks: the next create is refused. The limits are soft in this sense.

Check after publishing:
- `/api/health` shows `plansEnforced` `true`;
- an old account shows "Plan and usage" with the plan "Current plan" and its old limits;
- a new throwaway account shows "Free", 3 websites, 50 projects;
- creating a fourth website on the Free account is refused with a plain message, and everything already made still opens, edits, saves and exports;
- the "Plan and usage" section appears on the account page. With the flag off it does not.

## 5. Turning a flag off

For each one: set the flag to `false` (or remove it), publish, then check `/api/health` shows `false`. Nothing a person made is deleted by turning a flag off. Turn flags off in the reverse order: plans, billing, AI, legal.

| Flag | What people see after it is off | What is kept | Before you turn it off |
|---|---|---|---|
| `BINHI_PLANS_ENFORCED` | Everyone has the old limits again. The plan section disappears. | Subscription rows. Nothing is hidden. | Nothing. This is the safe first step. |
| `BINHI_BILLING_ENABLED` | Checkout, the portal and the webhook answer 403. The billing section goes away. | Subscription rows and the provider's ids. | Turn plans off first, or in the same publish. Otherwise accounts created at or after the cutoff stay on Free with no way to pay. |
| `BINHI_AI_ENABLED` | The drafting box and the AI page go away. Drafting answers 403. | Designs already drafted, as ordinary projects. Usage rows. | Nothing. |
| `BINHI_LEGAL_PUBLISHED` | The five pages, the footer, the sign-up box and the terms step go away. Checkout is no longer held for terms. | Each account's accepted version and time. | In production, turn AI off first or in the same publish. With AI on and legal off the app refuses to start. Billing should be off too, since checkout would no longer ask for the terms. |

Two cautions on billing:
- While billing is off the webhook refuses events. A real provider may retry or give up. Find out which before the first real customer.
- Turning billing off does not cancel anyone's subscription at the provider.

If the OpenAI key leaks: rotate it in the OpenAI project, update the secret in Replit, set `BINHI_AI_ENABLED=false`, and publish. Follow `docs/legal/DRAFT-incident-runbook.md`.

## 6. Measure the AI request time on Autoscale

**First, the timing check (no AI and no OpenAI cost).** This measures the proxy alone. AI can stay off.

1. Make a random secret of 32 or more letters and digits. Add it in Replit as the secret `BINHI_TIMING_CHECK_TOKEN`, then publish. Without it the check does not exist.
2. On your own computer, in a checkout of this repository, run `BINHI_TIMING_CHECK_TOKEN=<the same secret> npm run measure:proxy-timing -- https://binhi.replit.app`. Do not put the secret on the command line any other way, and do not paste it in chat.
3. It asks the site to wait 5, 15, 30, 45, 60, 70, 80 and 100 seconds, one at a time, sending nothing while it waits, the way an AI draft does. Each line says PASS or FAIL, how long it took and the status. The last line says whether waits of 70 seconds or less all passed.
4. Run it twice: once right after publishing and once after the app has been idle for a while. Write the results in the table below. The output also shows how many addresses arrived in `X-Forwarded-For`, which answers the hop-count question at the end of this section.
5. Remove the secret in Replit and publish again. Then check that `curl -s -o /dev/null -w "%{http_code}" https://binhi.replit.app/api/diag/wait?seconds=1` prints `404`.

If any wait of 70 seconds or less fails, stop and tell the engineer: AI must not be turned on until BINHI's limits are lowered below the proxy's.

**Then, with AI on**, check real drafts as below.

Do this on the published site, with AI on, using a throwaway account, before anyone else has AI.

1. Open the browser's Network tab. Press **Draft with AI**.
2. Write down the total time of the `POST /api/ai/drafts` request, and its status.
3. Do this 10 times, with sentences of different lengths, at different times of day, including a quiet period (the app may have been idle).
4. Also write down any 502, 503 or 504 answer, and any failure message on the page, and check the deployment log for the same draft. A request that fails on the page but finished in the log means the proxy cut it.
5. Compare with the window to check: a draft is expected to take somewhere between 4 and 70 seconds. BINHI stops at 70 seconds per request, and at 30 seconds for each call to OpenAI.

| Date and time | Seconds | Status | Page showed | Log showed |
|---|---|---|---|---|
| | | | | |

If any request is cut before 70 seconds, stop and tell the engineer. Nothing here has been measured yet.

Also measure, while you are on the published site: how many proxies Replit puts in front of the app, that is, how many addresses it adds to the `X-Forwarded-For` header before the request reaches BINHI. The server currently trusts that header as it arrives (`trustProxy: true` in `src/server/app.ts`), so the address BINHI sees for a request is the first one in that header. Nobody has measured the hop count. It must be confirmed before anyone changes `trustProxy`, for example to a fixed number of hops. Do not change it as part of this launch.

## 7. Legal-side steps

These come from the drafts in `docs/legal/`. They are not legal advice and nobody has reviewed them.

1. **Providers register.** Fill and verify `docs/legal/DRAFT-subprocessors.md`. For each row write the company's legal name, where data is stored, and the terms that apply. Mark "UNKNOWN" until someone has seen them. Update the OpenAI row (the server route exists now). Read the current OpenAI API data terms and note the date.
2. **Report and complaint addresses.** Set `BINHI_REPORT_ADDRESS` and `BINHI_COMPLAINTS_ADDRESS` as secrets. Send one test report and one test complaint to each, from outside. Check that mail arrives and that a named person reads it and knows what to do. The app sends no mail itself.
3. **Practice run.** Hold the practice run in `docs/legal/DRAFT-incident-runbook.md`, section "Before launch". Pretend the OpenAI key was posted publicly. Time how long it takes to rotate it in Replit and turn AI off. Record the time here: ________ . Also check the incident lead and a stand-in can reach the Replit account, the snapshot tool and the provider dashboard.
4. **Purge.**
   - Decide `BINHI_PURGE_AFTER_DAYS`. It is the number of days after deletion before content is removed. Billing records are kept; how long is counsel's decision.
   - Run the purge once on a **copy** of the database, never on production for the first run. Make the copy by restoring the snapshot or dump **into a separate, new database**. Never restore over the production database, and do not use a restore feature that replaces it in place.
   - Before you run it, check where it will point. `BINHI_DATABASE_URL` wins over `DATABASE_URL`. In a Replit shell `DATABASE_URL` is usually set, so set `BINHI_DATABASE_URL` yourself to the copy. Then print where it points, without the password: `node -e "const u=new URL(process.env.BINHI_DATABASE_URL||process.env.DATABASE_URL);console.log(u.hostname,u.pathname)"`. It must show the copy, not production.
   - Run `npm run build` first, in the same checkout. The purge script uses the built server in `dist/` when that folder exists, and only falls back to the sources when it does not, so an old `dist/` would run old code.
   - Then run `npm run purge:deleted` with `BINHI_PURGE_AFTER_DAYS` set. The script prints one line first, `Target database: host ..., name ...` (never the user or the password), and then purges at once. It does not ask. Keep that line as the record of what it used.
   - If media is stored on disk, point `BINHI_MEDIA_DIR` at a copy too.
   - Check one deleted account by hand: its content and files are gone, other accounts are untouched, and an account that had a subscription keeps a stub row.
   - Only after that, and after a person has checked a real deletion, may the privacy text say more than "marked deleted, not erased".
   - Nothing runs the purge on a schedule. You run it on purpose.

## 8. Where to look

- Results with exact commits: `docs/WEB_BUILD_LOG.md`.
- The design and the open decisions: `docs/superpowers/specs/2026-12-06-web-parity-ai-subscription-design.md`.
- Publishing and rollback: `docs/RELEASE_CHECKLIST_PHASE1.md`.
- The drafts: `docs/legal/`.
