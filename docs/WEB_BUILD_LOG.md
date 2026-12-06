# BINHI Web build log (BINHI-WEB-001)

Branch `web/parity-ai-subs-001`, worktree `C:\Users\hello\binhi-web-parity`. Local only: nothing is pushed, merged, published or deployed. One row per check, newest last. A failing or retried check is recorded as it happened.

## Results

| Task | commit | check | result |
|---|---|---|---|
| 0 | `c420b60` | `npm ci` | exit 0 (13 audit findings reported, not acted on) |
| 0 | `c420b60` | `npm run typecheck` | exit 0 |
| 0 | `c420b60` | `npm run test:unit` | 217 of 217, 24 files |
| 0 | `c420b60` | `npm run build` | exit 0 |
| 0 | `c420b60` | `npm test` with `BINHI_TEST_DATABASE_URL` set, PostgreSQL 14.25 | 312 of 312, 31 files (335 s) |
| 0 | desktop `8e48c28` | desktop baseline: `typecheck`, `desktop:typecheck` | exit 0, exit 0 |
| 0 | desktop `8e48c28` | desktop baseline: `test:unit` | 435 of 435, 34 files |
| 0 | desktop `8e48c28` | desktop baseline: `desktop:build`, `desktop:stage` | exit 0, exit 0 |
| 0 | desktop `8e48c28` | desktop baseline: `test:desktop:db`, run 1 (default limits) | **212 of 214, 2 failed**: the CRLF test and one 30 s timeout (see Desktop baseline findings). 10 minutes |
| 0 | desktop `8e48c28` | `test:desktop:db`, run 2, same command, nothing else of mine running | **185 of 214, 29 failed**: 28 timeouts (26 at 30 s, 1 at 120 s, 1 at 240 s) and the CRLF test. 36 minutes |
| 0 | desktop `8e48c28` | `test:desktop:db`, run 3, with the two accommodations below | 214 of 214, 19 files, 24 minutes |
| 0 | desktop `8e48c28` | desktop baseline: `test:desktop` (journey) | exit 0, 29 PASS lines, 0 FAIL, 0 blocked network requests |
| 0 | desktop `8e48c28` | desktop baseline: `test:desktop:phase3` | exit 0, 12 of 12 |
| 0 | desktop `8e48c28` | desktop baseline: `test:desktop:a11y` | exit 0, 24 page scans, 0 findings (automation only, not a WCAG claim) |
| 1 | `84cb3d7` | `git cherry-pick 36baa7f` | applied with no conflict; `package.json` and `package-lock.json` are exactly the commit's (`@fastify/static` 10.1.7 in both) |
| 1 | `84cb3d7` | `npm ci` (lock changed) | exit 0 |
| 1 | `84cb3d7` | `npx vitest run tests/unit/safe-filename.test.ts tests/integration/assets.test.ts tests/integration/creative.test.ts` | 42 of 42, 3 files |
| 1 | `84cb3d7` | literal brief inputs through `safeFilename` (throwaway `node` call, not committed): `evil.exe`, `a.png.exe`, `CON` with `.png` | `evil.png`, `a.png`, `_CON.png` |
| 1 | `84cb3d7` | `npm run typecheck` | exit 0 |
| 1 | `84cb3d7` | `npm run build` | exit 0 |
| 1 | `84cb3d7` | `npm run db:compat` | exit 0 (prints "REVIEW REQUIRED (annotated)" for migrations 0001, 0002, 0004; these are older, already-annotated migrations; Task 1 adds none) |
| 1 | `84cb3d7` | `npm test`, PostgreSQL 14.25 | 337 of 337, 32 files (81 s); Task 0 had 312 of 312 in 31 files, the difference is the 25 new tests of this commit |
| 1 | `84cb3d7` | `npm run test:e2e`, run 1 | **failed** in the keyboard-only journey: the edited heading did not render within 8 s, and then the failure message's own read of `#c-text` timed out at 30 s (`TimeoutError`, `e2e/run.ts:142`). No editor code changed in this commit, but its static-file dependency did (`@fastify/static` 8.3.0 to 10.1.7, which serves the client bundle to every e2e page). Run 2 passed. Investigated in "Fix round 1" below |
| 1 | `84cb3d7` | `npm run test:e2e`, run 2, same command, nothing else running | exit 0, 15 steps passed |
| 1 | `84cb3d7` | `npm run test:e2e:studio` | exit 0, 21 checks passed |
| 1 | `84cb3d7` vs desktop `8e48c28` and `4334cc6` | `git diff <desktop> HEAD -- src/server/assets/images.ts` | empty against both (0 lines) |
| 1 | `84cb3d7` vs desktop `8e48c28` and `4334cc6` | `@fastify/static` in `package.json` and `package-lock.json` | `10.1.7` in both files at web `84cb3d7`, desktop `4334cc6` and desktop `8e48c28`. `package.json` as a whole differs from desktop only in `version` (0.1.0 vs 0.1.5) and the `desktop:*` and `test:desktop*` scripts. `package-lock.json` differs in the same version line and in one hoisted `semver` 7.8.5 entry under `fastify` |
| 1 | `84cb3d7` on desktop `8e48c28` | `git apply --3way` of this commit's patch in the scratch worktree | applied "cleanly" and left the tree unchanged (`git status --short` empty): the same content is already on the desktop branch. The suites below therefore ran on the unmodified desktop `8e48c28` |
| 1 | desktop `8e48c28` | `desktop:build`, `desktop:stage` | exit 0, exit 0 |
| 1 | desktop `8e48c28` | `test:desktop:db` with the two accommodations (LF `electron-builder.yml`, `--no-file-parallelism --testTimeout=180000 --hookTimeout=180000`), run by hand, not through `desktop-check.sh` | 214 of 214, 19 files (829 s of test time, 14 minutes wall). Scratch worktree clean at `8e48c28` afterwards |
| 1 fix 1 | `c6e0ded` | `npx vitest run tests/unit/safe-filename.test.ts tests/integration/assets.test.ts tests/integration/creative.test.ts` (after adding the literal `a.png.exe` and `CON` rows) | 44 of 44, 3 files |
| 1 fix 1 | `c6e0ded` | `npm run typecheck`, `npm run build` | exit 0, exit 0 |
| 1 fix 1 | `c6e0ded` | `npm test`, PostgreSQL 14.25 | 339 of 339, 32 files |
| 1 fix 1 | `c6e0ded` | `npm run test:e2e:studio` | exit 0, 21 checks passed |
| 1 fix 1 | `c6e0ded` | `npm run test:e2e`, 3 unmodified runs | **run 1 failed with the same keyboard-journey `TimeoutError` as before; runs 2 and 3 passed (15 steps each)**: 1 of 3 failed. (My wrapper script first recorded run 1 as exit 0 because it echoed `$?` after a command substitution; the run log shows the failure and the table here is corrected) |
| 1 fix 1 | `c6e0ded` | `npm run test:e2e` with an untracked diagnostic copy of `e2e/run.ts` (adds screenshot, page text, console and network capture on that one failure path; otherwise identical), 26 runs | 25 passed, 1 failed (the 6th run of the first batch). Copy deleted afterwards |
| 1 fix 1 | `9f598ae` (base, clean detached throwaway worktree `C:\Users\hello\binhi-web-basecheck`, `npm ci` and `npm run build` there, `@fastify/static` 8.3.0, removed afterwards) | `npm run test:e2e`, 3 unmodified runs, then 20 runs with the diagnostic copy | 23 of 23 passed |
| 1 fix 1 | tally | all e2e runs of the keyboard-and-site journey | code of `84cb3d7`/`c6e0ded` (same non-test code): 31 runs, 28 passed, 3 failed with the same symptom. Base `9f598ae`: 23 runs, 23 passed. A 3-of-31 against 0-of-23 split by chance alone has probability about 0.18 (all three failures falling in the 31-run group), so these numbers do not show that the change causes it, and do not show that it does not. Not called flaky or caused |
| 2 | `2f8d9a1` | `npm run typecheck`, `npm run build` | exit 0, exit 0 |
| 2 | `2f8d9a1` | `npm test`, PostgreSQL 14.25 | 339 of 339, 32 files (Task 1 fix 1 had 339 of 339; this commit adds no unit or integration test) |
| 2 | `2f8d9a1` | `npm run test:e2e:studio` | exit 0, 22 checks (21 before, plus one new check for Ctrl+S, the Save button and the named design) |
| 2 | `2f8d9a1` | mutation check of the new studio assertion (throwaway edit, reverted, rebuilt): Ctrl+S handler made a no-op | `test:e2e:studio` failed at `e2e/studio.ts:427`, waiting for `.design-save[data-state="saved"]` (so the new assertion detects a broken shortcut) |
| 2 | `2f8d9a1` | `npm run test:e2e:auth`, first run | **exit 1**: `openssl req ...` could not run. This PC sets the user environment variable `OPENSSL_CONF` to `C:\Program Files\PostgreSQL\psqlODBC\etc\openssl.cnf`, which does not exist. Environment, not the code |
| 2 | `2f8d9a1` | `npm run test:e2e:auth`, rerun with `OPENSSL_CONF=` empty for that one command only (nothing changed system-wide) | exit 0, 7 checks |
| 2 | `2f8d9a1` | `npm run test:e2e:home-responsive`, first run | **exit 1**: `ERR_CONNECTION_REFUSED` at `127.0.0.1:4321`. The script mocks the API but needs the client served on port 4321 and does not start a server itself |
| 2 | `2f8d9a1` | `npm run test:e2e:home-responsive`, rerun with the built app served on 4321 against the disposable DB (stopped afterwards) | exit 0 (mobile 1 column, tablet 2, desktop 3, no horizontal overflow) |
| 2 | `2f8d9a1` | `npm run test:e2e`, 5 unmodified runs | **3 passed, 2 failed.** Run 1: same symptom as Task 1 (`TimeoutError` waiting for `#c-text` at `e2e/run.ts:142`; the 422 body was not captured). Run 5: a different failure: the keyboard journey passed, then `[console] Failed to load resource: net::ERR_CONNECTION_FAILED` and `locator.fill` timed out at `e2e/run.ts:375` waiting for `getByLabel('Your name')` on the second page; its `server.log` shows the server listening and no error (cause unknown) |
| 2 | `2f8d9a1` | `npm run test:e2e` with an untracked diagnostic copy of `e2e/run.ts` (captures every `/ops` response with request and body, console and page errors, status bar, page text and a screenshot on the `#c-text` failure path), 20 runs | 20 of 20 passed, so no 422 body was captured. Copy kept as `.txt` in the ignored evidence folder, not committed |
| 2 | `2f8d9a1` | tally of the keyboard-and-site journey on this commit | 25 runs, 23 passed, 2 failed (one with the Task 1 symptom, one with a connection failure). Across Tasks 1 and 2 on code that differs from the base `9f598ae`: 56 runs, 5 failed. Base `9f598ae`: 23 of 23. Not called flaky or caused: nothing here shows whether the base would also fail at this rate, and the Task 2 diff touches no website-editor code beyond the logo image, `app.css` tokens and `studio.css` |
| 2 | `2f8d9a1` | visual check, local app on port 4399 against the disposable DB, throwaway account on that server, Playwright and the built-in files: sign-in, sign-up, Home, design home, design editor, photo editor, light and dark | new mark shown on all 12 scans; logo and favicon files served as `image/png` (200); screenshots in `.superpowers/sdd/2026-12-06-web-parity-ai-subscription/evidence-task-2/` (ignored by git) |
| 2 | `2f8d9a1` | axe-core 4.14.0, tags wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa (same tags as `e2e/desktop-a11y.ts`), 12 scans: sign-in, sign-up, Home, design home, design editor, photo editor, each light and dark | 0 findings in all 12 (automation only, not a WCAG conformance claim). The web branch has no existing scan of these pages (only `e2e/templates.ts` scans the template pages), so this used a throwaway script |
| 2 | `2f8d9a1` on desktop `8e48c28` | `git apply --3way` of this commit's patch in the scratch worktree | applied with no conflict; only `e2e/studio.ts` changed (+33 lines). The other 13 files already hold this content on the desktop branch |
| 2 | `2f8d9a1` on desktop `8e48c28` | `typecheck`, `desktop:typecheck`, `desktop:build`, `desktop:stage` | exit 0 for all four |
| 2 | `2f8d9a1` on desktop `8e48c28` | `test:unit` | 435 of 435, 34 files (equals the baseline) |
| 2 | `2f8d9a1` on desktop `8e48c28` | `test:desktop:db` with the two accommodations (`desktop-check.sh`) | 214 of 214, 19 files (equals the baseline; about 5 minutes this time) |
| 2 | `2f8d9a1` on desktop `8e48c28` | `test:desktop`, `test:desktop:phase3`, `test:desktop:a11y` | 29 PASS and 0 FAIL; 12 of 12; 24 page scans, 0 findings (all equal the baseline). Scratch worktree reset with the guarded snippet, clean at `8e48c28` |
| 3 | pre-commit | `npm run test:e2e:studio`, `test:e2e:templates`, `test:e2e:home-responsive` on the working tree before the helper and the locator fix | **all three failed**, as the tutorial now exists: the Welcome dialog covered the menu button in `studio.ts` and `homepage-responsive.ts` (`.onb-dialog-layer intercepts pointer events`), and `templates.ts:481` found two "Save" buttons (the toolbar Save came with Task 2 and the templates suite was not in Task 2's list, so this was already broken at `6c84a0c`). Fixed in test tooling only (see Task 3 notes) |
| 3 | `94a623b` | `npm run typecheck`, `npm run build` | exit 0, exit 0 |
| 3 | `94a623b` | `npm run test:unit` | 333 of 333, 30 files |
| 3 | `94a623b` | `npm test`, PostgreSQL 14.25 | 430 of 430, 37 files (339 before; +84 ported onboarding tests, +2 wording tests, +5 web tests) |
| 3 | `94a623b` | `npx vitest run` on the four ported onboarding test files before any edit | 84 of 84 |
| 3 | `94a623b` | `npm run test:e2e:onboarding` | exit 0: 6 behaviours, 5 axe scans, 0 findings (automation only, not a WCAG claim). An earlier run of the same script found `color-contrast` on the step card because it scanned while the card was still fading in; the script now waits for running animations to finish |
| 3 | `94a623b` | `npm run test:e2e:studio` | exit 0, 22 checks |
| 3 | `94a623b` | `npm run test:e2e:templates` | exit 0 on one run, and one other run on the same client code failed (see below); (every template journey, axe check; the run rewrote `docs/TEMPLATE_INVENTORY.json`'s `generatedAgainstCommit`, reverted, not committed) |
| 3 | `af7490b` | `npm run test:e2e:templates` rerun on the final code commit | exit 0, 77 checks, 62 templates, 4m48s. This does not explain the earlier failure: on the tree of `94a623b` one run failed with `TimeoutError` at `e2e/templates.ts:257` waiting for `.design-save[data-state="saved"]` during the text-edit step of the template design journey; no `/ops` body or page state was captured, so the cause is unknown (not called flaky or caused) |
| 3 | `94a623b` | `npm run test:e2e:auth` with `OPENSSL_CONF=` empty for that command only | exit 0 |
| 3 | `94a623b` | `npm run test:e2e`, 4 unmodified runs | **3 passed, 1 failed** (run 2): the Task 1 and 2 symptom, `TimeoutError` waiting for `#c-text` at `e2e/run.ts:142`; no `/ops` body was captured (the unmodified script does not capture) |
| 3 | `af7490b` | `npm run test:e2e:home-responsive` with the built app on 4321 | exit 0 (`af7490b` differs from `94a623b` only in `e2e/homepage-responsive.ts`, +2 lines; the rows above stay valid for it) |
| 3 | `af7490b` | `npm run test:e2e`, 3 unmodified runs | 3 of 3 passed |
| 3 | `af7490b` | `npm run test:e2e` with an untracked diagnostic copy of `e2e/run.ts` (captures every `/ops` response, console, page errors, page state on the failure path), 12 runs | 12 of 12 passed, so no failure was captured. Copy deleted from `e2e/`; kept as `.txt` in the ignored evidence folder |
| 3 | tally | keyboard-and-site journey, Task 3 | 19 runs, 1 failed (`94a623b`). Across Tasks 1 to 3 on code that differs from the base `9f598ae`: 75 runs, 6 failed. Base: 23 of 23. Not called flaky or caused; the failures are not explained |
| 3 | `af7490b` (full 7-step walk, throwaway script, not committed) | a new account does all seven steps through the interface, then axe on the step 7 card and the completion dialog | status `COMPLETED`, verified 1 to 7, a PNG downloaded; 0 axe findings on both surfaces |
| 3 | `af7490b` on desktop `8e48c28` | `git apply --3way` of the desktop-valid part (10 files under `src/client/onboarding` and the two onboarding unit tests; generated with `git diff desktop/ai-draft-001 af7490b -- <those paths>`) | applied, no conflict |
| 3 | `af7490b` on desktop `8e48c28` | `typecheck`, `desktop:typecheck`, `desktop:build`, `desktop:stage` | exit 0 for all four |
| 3 | `af7490b` on desktop `8e48c28` | `test:unit` | 442 of 442, 35 files (435 baseline plus 7 new tests) |
| 3 | `af7490b` on desktop `8e48c28` | `test:desktop:db` with the two accommodations | 214 of 214, 19 files (equals the baseline; 4 minutes) |
| 3 | `af7490b` on desktop `8e48c28` | `test:desktop`, `test:desktop:phase3` | 29 PASS and 0 FAIL; 12 of 12 (equal the baseline) |
| 3 | `af7490b` on desktop `8e48c28` | `test:desktop:onboarding` (desktop tutorial acceptance suite, not in `desktop-check.sh`) | 22 of 22, 25 axe scans with 0 violations, 0 external requests |
| 3 | `af7490b` on desktop `8e48c28` | `test:desktop:a11y`, 5 runs with the patch | **2 passed, 3 failed**: one `color-contrast` (serious) finding each time, in dark theme, on a different page each time (projects, brand-kits, brand-kits). The element in the one run I opened is the active sidebar link with background `#3a5748`, probably caught mid-transition (not proven) |
| 3 | desktop `8e48c28`, no patch (patch discarded, client rebuilt) | `test:desktop:a11y`, 5 runs | **1 passed, 4 failed** with the same rule, dark theme (projects; design-studio; home; home and projects, two findings in that run). So this failure is present without the patch on this PC today; the baselines at Tasks 0 and 2 each passed once. Cause not investigated |
| 3 | desktop `8e48c28` | scratch worktree after the check | reset with the guarded snippet inside the run script, clean at `8e48c28`, built without the patch |
| 4 | `b20fdc4` | `npx vitest run tests/unit/plans.test.ts` before `src/core/plans.ts` existed (red), then after | red: "Cannot find module '../../src/core/plans.js'", no tests; green: 16 of 16 |
| 4 | `009fd22` | `npx vitest run tests/unit/config.test.ts` after adding the 8 plan-setting tests, before the config change (red), then after | red: 8 failed, 6 passed; green: 14 of 14 |
| 4 | `1fdea6e` | `npx vitest run tests/integration/plans.test.ts` against a temporary stub that always answered legacy (red), then with the real service | red: 20 failed, 4 passed; green: 25 of 25 |
| 4 | `29ecdf6` | `npm run db:migrate` on a throwaway database built from migrations 0000 to 0004 with sample rows in the existing tables (dropped afterwards) | applied the new migration only (migrations 1 to 6 recorded); the existing rows were intact; `binhi_subscriptions` was created empty |
| 4 | `29ecdf6` | `npm run db:migrate` on `binhi_web_test`, `npm run db:compat`, `npx vitest run tests/unit/migrations.test.ts` | applied; db:compat exit 0 (0005 carries the reviewed marker); migrations test 12 of 12 |
| 4 | `b58c6fc` | `npm run typecheck`, `npm run build`, `npm run db:compat` | exit 0, exit 0, exit 0 |
| 4 | `b58c6fc` | `npm run test:unit` | 364 of 364, 32 files (of which 31 are new: 16 plans, 8 config, 7 plan section) |
| 4 | `b58c6fc` | `npm test`, PostgreSQL 14.25 (enforcement off, every existing integration test unchanged) | 486 of 486, 40 files (of which 31 unit tests and 25 integration tests are new in this task). No existing test was edited except the two list edits the brief names (`tests/helpers.ts` truncate list, `tests/unit/migrations.test.ts` file list) |
| 4 | `b58c6fc` | `npm run test:e2e:studio`, `npm run test:e2e:onboarding` | exit 0, 22 checks; exit 0, 6 behaviours, 5 scans, 0 findings (automation only) |
| 4 | `b58c6fc` | `npm run test:e2e:auth` with `OPENSSL_CONF=` empty for that command only | exit 0, 7 checks |
| 4 | `b58c6fc` | `npm run test:e2e:home-responsive`, built app served on 4321 against the disposable DB | exit 0 (3 columns at 1280 px, 2 at 768 px, 1 at 375 px) |
| 4 | `b58c6fc` | `npm run test:e2e`, 3 unmodified runs | 3 of 3 passed (15 steps each) |
| 4 | `b58c6fc` | `npm run test:e2e:templates`, run 1 | **failed**: `TimeoutError` at `e2e/templates.ts:149` waiting for the "Publish now" button, after 22 PASS lines (the last was `tpl.site.launch`). Not the `#c-text` signature; no `/ops` body or page state captured; cause unknown (not called flaky or caused) |
| 4 | `b58c6fc` | `npm run test:e2e:templates`, run 2, same command | exit 0, 77 checks, 62 templates. The run rewrote `docs/TEMPLATE_INVENTORY.json`; reverted, not committed. Two earlier attempts of the batch overlapped by my mistake (the batch script was started twice); both were killed and the batch was rerun alone, and the figures here are from that clean rerun |
| 4 | `b58c6fc` | account page "Plan and usage" check, built app with enforcement on, throwaway accounts, Playwright and axe-core 4.14.0 (wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa), `/account` free, over the free limit, grandfathered, 375 px wide, load failure with retry, light and dark | 0 findings in all 9 scans (automation only, not a WCAG conformance claim); heading order "Sign-in methods", "Plan and usage", "Delete account"; no button or link inside the section when the plan loads; retry worked. Screenshots and the script copy are in the ignored evidence folder `evidence-task-4/` |
| 4 | `b58c6fc` on desktop `8e48c28` | `git apply --3way` of the five Task 4 commits (`git format-patch --stdout cabcdc2..b58c6fc`, one mailbox of 5 patches) in the scratch worktree | applied, 22 files, no conflict |
| 4 | `b58c6fc` on desktop `8e48c28` | `typecheck`, `desktop:typecheck`, `desktop:build`, `desktop:stage` | exit 0 for all four (the desktop's hand-built `Config` still compiles because `plansEnforced` and `plansCutoff` are optional) |
| 4 | `b58c6fc` on desktop `8e48c28` | `test:unit` | 466 of 466, 36 files (31 of them new) |
| 4 | `b58c6fc` on desktop `8e48c28` | `test:desktop:db` with the two accommodations (`desktop-check.sh`) | **234 of 239, 5 failed** (3 files). The suite now includes the 25 new integration tests (25 of the 239 are the new integration tests), and they pass on PGlite with migration 0005 applied. The 5 failures are tests that hard-code the number of migrations (5 to 6, "it has 6 database migrations; this version knows 5", a `.sql` file count of 4) in `data-transfer.test.ts`, `desktop-units.test.ts` and `reliability.test.ts` |
| 4 | `b58c6fc` on desktop `8e48c28` | `test:desktop` (journey) | **failed** at `e2e/desktop.ts:175`: `/(\d+) migrations recorded/` read 6, the script expects "5"; 4 PASS lines before it |
| 4 | `b58c6fc` on desktop `8e48c28` | `test:desktop:phase3`, `test:desktop:a11y` | 12 of 12; 24 page scans, 0 findings (equal the baseline) |
| 4 | `b58c6fc` on desktop `8e48c28` | diagnostic rerun with throwaway edits in the scratch worktree (migration counts 5 to 6 in the failing assertions and the journey; discarded afterwards): the three db files, then `test:desktop` | first rerun of the three files: 30 of 31 passed; the "older schema" test in `data-transfer.test.ts` needed one more count change, after which `data-transfer.test.ts` passed 4 of 4. `test:desktop` then passed: 29 PASS, 0 FAIL, 0 blocked network requests. So the only desktop failures were migration-count assertions |
| 4 | desktop `8e48c28` | scratch worktree after the check | reset with the guarded snippet, clean at `8e48c28`; `desktop:build` and `desktop:stage` rerun without the patch |
| 5 | `895625a`, `dddee9a` | `npx vitest run tests/unit/ai-openai.test.ts` before the adapter existed (red), then after | red: "Cannot find module '../../src/server/ai/openai.js'"; green: 49 of 49 |
| 5 | `2b6b1e7` | `npx vitest run tests/unit/config.test.ts` with the 6 AI-setting tests, before the config change (red), then after | red: 6 failed, 14 passed; green: 20 of 20 |
| 5 | `e65182c` | reservation tests in `tests/integration/ai.test.ts` before `src/server/ai/usage.ts` existed (red), then after | red: module missing; green: 9 of 9 (20 sessions for one user, 10 accounts against a cap, mixed load, one user in both groups, on separate connections) |
| 5 | `e65182c` | temporary mutations, reverted: both advisory locks removed; group lock removed; user lock removed | 3 failed (20 vs 5, 10 vs 3, 24 vs 5) in 3 of 3 runs; 2 failed; 1 failed (6 vs 5) in 3 of 3 runs once the one-user-both-groups test was added (before it, the user-lock mutation went undetected) |
| 5 | `5e70987`, `ecf5ebf` | `npx vitest run tests/integration/ai.test.ts` with route registration disabled (red), then with the routes | red: 31 failed, 12 passed; green: 43 of 43. Route mutations (reverted): no browser abort in the signal, 2 failed; release disabled, 1 failed |
| 5 | `844258a` | `npm run typecheck`, `npm run build`, `npm run db:compat` | exit 0, exit 0, exit 0 (0006 carries the reviewed marker) |
| 5 | `844258a` | `npm run test:unit` | 455 of 455, 35 files |
| 5 | `844258a` | `npm test`, PostgreSQL 14.25, AI off by default | 620 of 620, 44 files (134 new: 28 draft rules, 49 adapter, 6 config, 8 client, 43 integration). Existing tests edited only in the two lists (`tests/helpers.ts` truncate list, `tests/unit/migrations.test.ts`) plus two optional options in `tests/helpers.ts` |
| 5 | `844258a` | `npm run test:e2e:ai` (AI on with a loopback fake, then AI off, then signed out) | exit 0, 10 checks, 6 axe scans (Home with the notice line, editor banner, `/ai`, light and dark), 0 findings (automation only) |
| 5 | `844258a` | `npm run test:e2e:studio`, `test:e2e:onboarding`, `OPENSSL_CONF= npm run test:e2e:auth` | exit 0, 22 checks; exit 0, 6 behaviours, 5 scans, 0 findings; exit 0, 7 checks |
| 5 | `844258a` | `npm run test:e2e:home-responsive`, built app on 4321 | **exit 1**: "mobile: no console/page errors", one 404. The script mocks all `/api/**` and answers 404 to unknown routes; Home now asks `GET /api/ai/status` when signed in. Fixed in test tooling only in `2121d46` (the mock answers what the real server answers with AI off) |
| 5 | `2121d46` | `npm run test:e2e:home-responsive`, rerun | exit 0 (mobile, tablet, desktop) |
| 5 | `844258a` | `npm run test:e2e`, up to 3 runs | run 1 failed with the known `#c-text` `TimeoutError` at `e2e/run.ts:142`; run 2 exit 0, 15 steps |
| 5 | `844258a` | `npm run test:e2e:templates` | exit 0, 77 checks, 62 templates; `docs/TEMPLATE_INVENTORY.json` reverted, not committed |
| 5 | `844258a` on desktop `8e48c28` | `git apply --3way` of the Task 4 code patch, then the Task 5 patch | Task 4 applied clean; Task 5 conflicted in `package.json`, `src/client/main.tsx`, `StudioHome.tsx`, `StudioShell.tsx`, `DesignEditor.tsx`, `studio.css` (the desktop has its own AI UI) and add/add on `tests/unit/ai-openai.test.ts`. Reset, reapplied with those 7 paths excluded: 34 files, no conflict |
| 5 | `844258a` on desktop `8e48c28` | `typecheck`, `desktop:typecheck`, `desktop:build`, `desktop:stage`; `test:unit` | exit 0 for all four; 480 of 480, 37 files |
| 5 | `844258a` on desktop `8e48c28` | `test:desktop:db` (`desktop-check.sh`) | **271 of 282, 11 failed**: 5 migration-count assertions as in Task 4, now reading 7; 6 in `tests/integration/ai.test.ts` (37 of 43 pass on PGlite): 5 open separate connections and, with no `BINHI_TEST_DATABASE_URL` there, fell back to the desktop default `127.0.0.1:5432`, where the PostgreSQL service refused them ("password authentication failed", nothing ran); 1 log test finds an empty log because the desktop helper does not pass the log stream |
| 5 | `844258a` on desktop `8e48c28` | `test:desktop`; `test:desktop:phase3` | **failed** at `e2e/desktop.ts:175` ("7 migrations recorded", expects 5), 4 PASS lines before it; 12 of 12 |
| 5 | `844258a` on desktop `8e48c28` | `test:desktop:a11y`, run 1, then rerun alone | 1 of 24 scans with a finding (`templates` dark, `color-contrast` serious, the flake Task 3 saw without a patch); rerun 24 scans, 0 findings |
| 5 | desktop `8e48c28` | scratch worktree after the check | reset with the guarded snippet, clean at `8e48c28`; `desktop:build` and `desktop:stage` rerun without the patch |

## Fix round 1: what the one captured failure shows

Diagnostic copy, head `c6e0ded`, failing run (files kept in `.superpowers/sdd/2026-12-06-web-parity-ai-subscription/evidence-task-1-fix-1/`, not committed): the editor page had loaded completely (toolbar, panels, canvas with the template, all `/assets/*.js` and `/assets/*.css` requests answered 200, no failed requests, no page errors). `POST /api/sites/<id>/ops` was answered **422 Unprocessable Entity**, the status bar read "Revision 0" and "Nothing selected", and `#c-text` was absent because the Heading insert had been rejected, so no element existed to select. In `src/server/sites/service.ts` a 422 there means `applyOperations` threw an `OperationError`. That is operation or editor logic, not file serving. The 422 response body was not captured in that run (capture was added afterwards; 40 later runs did not fail again), so the exact `OperationError` code is unknown. This points away from static serving for that failure; it does not explain why the operation was rejected, and it does not prove the other two failures had the same cause (their logs only show the same `TimeoutError`).

## Environment

| Item | Value |
|---|---|
| Date | 2026-12-06 |
| Machine | developer PC, Windows 11 Pro, 8 GB, free memory 1.2 to 1.4 GB while working, Defender running, other Claude sessions active |
| Node | v26.13.1 |
| npm | 12.2.3 |
| PostgreSQL | 14.25 (`C:\Program Files\PostgreSQL\14`); CI and the production plan use 16 |
| Test database | `binhi_web_test`, user `binhi` (superuser, trust auth), `127.0.0.1:54339`, data directory `C:\Users\hello\binhi-web-pgdata\data` (outside every repo) |
| Web worktree HEAD at Task 0 | `c420b60` |
| Scratch desktop worktree | `C:\Users\hello\binhi-web-desktopcheck`, detached at `8e48c28` (tip of `desktop/ai-draft-001`, package version 0.1.5), `core.autocrlf=true` |
| Smart App Control | read only: registry `HKLM\SYSTEM\CurrentControlSet\Control\CI\Policy`, value `VerifiedAndReputablePolicyState` = 0 (Off) at 2026-12-06 20:22 local. Nothing was changed. The Electron suites ran from source (no installer), as in BINHI-AI-001 |

### Node mismatch

The project targets Node 22 (`.github/workflows/ci.yml`, `.replit`, README). This PC has Node 26.13.1. `package.json` says `"node": ">=22"`, so npm did not warn. Node was not changed. No web or desktop check failed because of it. What can be seen in the logs: Node prints `DEP0205` (`module.register()` is deprecated) and Fastify prints `FSTDEP023`; both are warnings only. Nothing here proves that a result on Node 26 equals a result on Node 22. CI on Node 22 stays the authority. npm 12 also blocked the install scripts of three `esbuild` copies (web) and `electron-winstaller` (desktop); no check needed them.

## Disposable PostgreSQL (restart and run the web tests)

Loopback only, one port, nothing shared with the PostgreSQL service on port 5432 (left alone). Never pipe `pg_ctl` output: it hangs the shell, so send it to a file.

```bash
B="/c/Program Files/PostgreSQL/14/bin"; D=/c/Users/hello/binhi-web-pgdata
# first time only
"$B/initdb.exe" -D "$(cygpath -w $D/data)" -U binhi -A trust -E UTF8 --locale=C > $D/initdb.log 2>&1
# start (the data directory already exists, so only this is needed again)
"$B/pg_ctl.exe" -D "$(cygpath -w $D/data)" -l "$(cygpath -w $D/server.log)" -o "-p 54339 -c listen_addresses=127.0.0.1" -w start > $D/start.out 2>&1
"$B/createdb.exe" -h 127.0.0.1 -p 54339 -U binhi binhi_web_test      # first time only; "already exists" afterwards is fine
# run the web tests (from C:\Users\hello\binhi-web-parity)
BINHI_TEST_DATABASE_URL=postgres://binhi@127.0.0.1:54339/binhi_web_test npm test
# e2e scripts need the same variable, for example: npm run test:e2e:studio
# stop
"$B/pg_ctl.exe" -D "$(cygpath -w $D/data)" -m fast -w stop > $D/stop.out 2>&1
```

The same steps are in `C:\Users\hello\binhi-web-pgdata-scripts\pg.sh` (`init`, `start`, `stop`, `status`, `url`); that folder is outside the repo and not committed. `npm test` takes about 5.5 minutes here (335 s). If the shell moves it to the background, wait for it; do not start a second copy against the same database.

The test helper refuses any database whose name does not look like a test database, and any that equals `BINHI_DATABASE_URL` or `DATABASE_URL` (`tests/test-database.ts`). The URL above has `test` in its name.

## Desktop check (used in Tasks 1 to 4)

Purpose: show that web code shared with BINHI Desktop still passes the desktop suites. The scratch worktree is never committed to; every check ends with it back at the clean desktop commit.

1. Commit the task in the web worktree, then write its patch outside the repo: `git format-patch -1 --stdout > <scratchpad>/task-N.patch`. Use `git diff --cached --binary` instead if the change is not committed yet.
2. Every git command that touches the scratch worktree names it with `git -C /c/Users/hello/binhi-web-desktopcheck`, because agent shells reset their working directory between calls and a bare `git` would act on whatever checkout the shell lands in. Confirm it is clean and on the desktop tip: `git -C /c/Users/hello/binhi-web-desktopcheck status --short` prints nothing and `git -C /c/Users/hello/binhi-web-desktopcheck rev-parse --short HEAD` equals `git rev-parse --short desktop/ai-draft-001` (`8e48c28` at Task 0). If the desktop branch has moved, `git -C /c/Users/hello/binhi-web-desktopcheck checkout --detach desktop/ai-draft-001` and redo steps 4 and 5 of this list on the new base. Never check out `desktop/ai-draft-001` itself in this worktree: another worktree holds it.
3. Apply: `git -C /c/Users/hello/binhi-web-desktopcheck apply --3way <scratchpad>/task-N.patch` (use an absolute patch path). If it does not apply, stop and report it as a finding; do not edit the desktop files by hand to make it fit. `--3way` also stages the result.
4. If the patch changes `package.json` or `package-lock.json`, run `npm ci` there; if it changes `desktop/` dependencies run `npm run desktop:tools`.
5. Run `bash /c/Users/hello/binhi-web-pgdata-scripts/desktop-check.sh <scratchpad>/desktopcheck-task-N`. It runs, in this order, with one log per step: `npm run typecheck`, `npm run desktop:typecheck`, `npm run test:unit`, `npm run desktop:build`, `npm run desktop:stage`, `npm run test:desktop:db -- --no-file-parallelism --testTimeout=180000 --hookTimeout=180000`, `npm run test:desktop`, `npm run test:desktop:phase3`, `npm run test:desktop:a11y`, then writes `summary.txt`. It takes about 45 minutes on this PC and must run in the background with nothing else heavy running (see findings). `desktop:build` and `desktop:stage` are not in the Task 0 brief but the Electron suites refuse to start without them, and they must be rerun after every patch because the desktop app serves the built client.
6. Record in this file one row per task: the web commit hash, the desktop base hash, and the pass counts from `summary.txt` (unit tests, database tests, journey PASS lines, phase 3, accessibility scans). A failure is recorded as it happened; rerun once with nothing else running and record both.
7. Discard the change with the guarded snippet below, run it as a call whose first line is `cd /c/Users/hello/binhi-web-desktopcheck`. The snippet itself has no `cd`: it refuses (exit 1, nothing reset) unless the current directory's top level is the scratch worktree, so it cannot destroy work in the web worktree or any other checkout; its git commands are also anchored with `git -C`. It ends with `git status --short`, which must print nothing.

   ```bash
   (
     W=C:/Users/hello/binhi-web-desktopcheck
     [ "$(git rev-parse --show-toplevel)" = "$W" ] || { echo "REFUSED: current directory is not $W; cd there first"; exit 1; }
     git -C "$W" reset --hard HEAD && git -C "$W" clean -fd && git -C "$W" status --short
   )
   ```

   Never type a bare `git reset --hard` or `git clean` for this step. The brief said `git checkout -- .`; that is not enough, because `git apply --3way` stages the change and `git checkout -- .` restores the working files from the index, so the patch would stay. The scratch worktree is disposable and holds no other work, which is why the hard reset is acceptable there and only there.

Expected baseline for the comparison (desktop `8e48c28`, no patch): unit 435 of 435 in 34 files; database tests 214 of 214 in 19 files; journey 29 PASS lines, 0 blocked network requests; phase 3 12 of 12; accessibility 24 scans, 0 findings.

## Desktop baseline findings (not hidden)

The first clean baseline did not pass the database suite as the brief's plain command runs it.

1. **CRLF in `electron-builder.yml`.** `tests/desktop/package-layout.test.ts` matches the file with a pattern that needs LF. A fresh Windows checkout with `core.autocrlf=true` writes CRLF, so the test fails on every fresh worktree. This is the same failure BINHI-AI-001 recorded. The committed file has LF. The check rewrites the file with the bytes of `git show HEAD:electron-builder.yml` (SHA-256 `debb51f743401826a284c9a74ddac2f95b15ae4837e37cd6bc1af91eea773fd5`, equal to the committed bytes) for the database suite only and then restores the checked-out form. `git status` shows the file as modified during that run, with no content difference. This is a defect of the desktop test on Windows checkouts; it is not fixed here.
2. **Timeouts under load.** The default per-test limit is 30 s. On this 8 GB PC (free memory about 1.3 GB, Defender scanning) Electron-launching tests exceed it. Run 1 had one timeout (`tests/desktop/reliability.test.ts`, "works without an account"). Run 2, repeated with nothing of mine running, had 28 timeouts in 5 files (backup-phase2, data-transfer, phase3-reliability, project-package, reliability) and took 36 minutes. Run 3 with `--no-file-parallelism --testTimeout=180000 --hookTimeout=180000` passed 214 of 214. The failures are time limits, not assertion failures, but they are not proven to be only that: no failing test was inspected beyond its error line. BINHI-AI-001 and BINHI-BRAND-001 recorded the same limit.
3. Run 1 and run 2 used the unchanged `npm run test:desktop:db`; only run 3 used the accommodations. All three outcomes are in the table.
4. `test:desktop`, `test:desktop:phase3` and `test:desktop:a11y` passed on the first try. The first full baseline pass (typecheck to a11y) took 23 minutes of wall time with the database suite included.

## Local findings from the web checks

- `npm test` (web, PostgreSQL 14.25) printed Fastify `FSTDEP023` deprecation warnings (`disableRequestLogging`); no failures.
- `npm run build` produced `dist/` (git-ignored). `git status` stayed clean after every web check.
- The prior evidence folder `C:\Users\hello\binhi-evidence\BINHI-AI-001\` was read, not changed. Its disposable server used port 54329 and a scratchpad data directory; this one uses port 54339 and `C:\Users\hello\binhi-web-pgdata`.
- The desktop-check apply and discard steps were tried once with this file's own patch: `git apply --3way` printed "Falling back to direct application" for the new file and staged it; `git checkout -- .` left it staged; `git reset --hard HEAD && git clean -fd` returned the scratch worktree to clean `8e48c28`. The nine-step suite run itself was not repeated with a patch in Task 0; its baseline is the table above.

## Task 1 notes

- The brief names three expectations. In the committed tests, `evil.exe` holding PNG bytes is covered literally (`tests/integration/assets.test.ts:49`, `creative.test.ts:20`, `safe-filename.test.ts` row 11). In `84cb3d7`, `a.png.exe` and `CON` were not literal test inputs (the tests used `evil.png.exe`, `con.png` and `LPT1`). Fix round 1 added the literal rows `["a.png.exe", ".png", "a.png"]` and `["CON", ".png", "_CON.png"]` to `tests/unit/safe-filename.test.ts` in `c6e0ded`; the three vitest files then ran 44 of 44.
- Desktop check scope for Task 1 followed the brief: the unchanged desktop code already holds this commit, so only `desktop:build`, `desktop:stage` and `test:desktop:db` were run. `typecheck`, `desktop:typecheck`, `test:unit`, `test:desktop`, `test:desktop:phase3` and `test:desktop:a11y` were not rerun for this task. `desktop-check.sh` was not used.
- `npm ci` at `84cb3d7` reported 11 vulnerabilities (7 moderate, 4 high); Task 0 reported 13 at `c420b60`. The drop is consistent with the four `@fastify/static` advisories this commit clears (not verified advisory by advisory). Not acted on further.
- Rows marked `84cb3d7` ran on that commit; rows marked `c6e0ded` ran on the head after the test-only change. `c6e0ded` differs from `84cb3d7` only in `tests/unit/safe-filename.test.ts` (+2 lines). The commits that edit this log change only `docs/WEB_BUILD_LOG.md`; no code or test file differs between them and `c6e0ded`.


## Task 2 notes

- Ported from desktop `4334cc6`: the five logo images, `Logo.tsx`, `AuthScreens.tsx`, `index.html` favicon links, `app.css` (whole file: every hunk is ungated), `brand.ts` (`export function backgroundBehind`, the only change), `studio.css` by hunk (button-link colours, navigation active colour in the top nav and the sidebar, `.studio-home-status-line`; the `.desktop-*` block is not copied), `DesignEditor.tsx` (Save button, Ctrl/Cmd+S, hidden `h1`, no `aria-label="Back"`) and `DesignStudioHome.tsx` (optional Design name). Deliberately left out: `ExportToFolderButton`, `ExportProjectButton`, the AI banner, every `signals.*` call, `useLocation`, and the desktop `beforeunload` code in `useDesignEditor.ts`.
- Left out although it is on desktop and not in the brief: the text layer `aria-label` change in `DesignEditor.tsx` (`layer.type === "text" ? layer.text : layerLabel(layer)`). The 12 axe scans found nothing without it.
- `Logo.tsx` was taken unchanged as the brief says; its comment points to `build/brand/` and `scripts/brand/make-brand-assets.py`, which do not exist on this branch.
- `e2e/studio.ts`: the design now gets its name from the new Design name field before the size is chosen, so a named design opening with its name is checked on the main flow (the later project-count assertion is unchanged). For the Ctrl+S step, the page-side `setTimeout` calls with delays of 500 to 3000 ms are replaced by a no-op while the step runs, so autosave cannot produce the "saved" state; the mutation check above shows the step fails when the shortcut is removed.
- Rows marked `2f8d9a1` ran on that commit. The commit that adds these rows changes only `docs/WEB_BUILD_LOG.md`.

## Task 3 notes

- Ported from desktop `4334cc6`: the 13 files of `src/client/onboarding/` and four unit tests. `steps.ts` and `state.ts` are unchanged from the desktop. Added for the web: `platform.ts` (desktop-or-web test, same expression as the desktop's `isDesktopApp`, because `LocalProfileGate` does not exist on the web), `routes.ts` (`isStudioRoute`), `StudioOnboarding.tsx` (the web mount), `strings.ts` now builds its wording with `copy(desktop)`.
- Mount: `main.tsx` renders `<StudioOnboarding />` after `<App />`. It mounts the engine only for a signed-in person on a studio route (Today, Projects, Recent, Assets, Templates, Brand Kits, Settings, `/studio/*`). Signed out, on the sign-in and sign-up screens and in the Website Builder it mounts nothing. The engine is keyed by user id, and sign-out detaches the controller in a layout effect.
- Storage was already keyed by the user id (`binhi.onboarding.v1:<id>`); the preference and the kill switch (`binhi.onboarding.disabled`) are browser-wide. Progress is per browser: another browser or device starts fresh.
- Web step 7 says "press Download PNG" and counts the press of Download PNG after a PNG render (new `signals.exportSaved` call on that link). A browser gives no confirmation that a file was saved.
- Test tooling: the other web suites skip the Welcome through the real "Skip for Now" button (`e2e/onboarding-helpers.ts`, as the desktop suites do); `e2e/templates.ts` scopes its Save click to the Properties panel.
- Rows marked `94a623b` ran on that commit, `af7490b` on the next. The commit that adds these rows changes only `docs/WEB_BUILD_LOG.md`.

## Task 4 notes

- New: `src/core/plans.ts` (the only place the plan numbers live, plus neutral display names), `src/server/billing/entitlements.ts`, `src/server/billing/routes.ts` (only `GET /api/account/plan`), table `binhi_subscriptions` and migration `0005_binhi_plans.sql` (additive; first-line `-- binhi:compatibility-reviewed` marker for the foreign key and the unique index). Four coordinated edits for the new table: `src/server/db/schema.ts`, migration plus `migrations/meta/_journal.json` (and the generated `0005_snapshot.json`), the truncate list in `tests/helpers.ts`, the file list in `tests/unit/migrations.test.ts`. `docs/DATA_MODEL.md` got one row.
- Flags ship off. `BINHI_PLANS_ENFORCED` accepts only true, 1, false, 0 or empty (anything else is a configuration error, so a typo cannot leave enforcement quietly off). `BINHI_PLANS_CUTOFF` is an ISO date, with or without time and offset; a time without an offset is refused so the instant never depends on the machine's zone. Enforcement on with no cutoff makes startup refuse.
- With enforcement off the entitlement service answers `legacy` without reading the database, so nothing changes for anyone and a database without the new table (an older schema) is untouched.
- The subscriptions table has one deviation from the spec text: a surrogate `id` primary key plus a unique index on `user_id`; `provider`, `provider_customer_id` and `provider_subscription_id` are nullable (a plan can be granted by hand later). `last_event_at` is included as the brief says.
- Rows with a plan other than plus or pro, or a status other than active, past_due or canceled, are ignored (the account is treated by its age). A past due row with no `past_due_since` is treated as expired.
- Limits block creation only. Tested: an account whose Plus plan ended and who holds 10 websites and 61 projects against free limits of 3 and 50 can still open, edit, save, preview, publish, rename and delete, and only creating is refused. "Export" on the web is rendered in the browser from the document the server returns, so the server test reads the project back; there is no server export route to gate.
- Messages keep their wording and the 400 status; the plan's number is in the text ("You can have up to 3 websites"). The two media messages had no number before; they now end with it in brackets ("(50 MB)", "(500 files)").
- The account page shows "Current plan" for the grandfathered plan (not "Legacy"), "Free", "Plus", "Pro" as placeholder names, websites and projects used of the limit, media per website, no AI count (the AI feature does not exist yet), no price and no purchase control, and says the names and limits are not final.
- Desktop: nothing is ported. This was only a check that the shared code does not break the desktop. `Config` gained two optional members so the desktop's hand-built config still compiles. If migration 0005 were ever ported to the desktop it would be a desktop schema change: the desktop schema tests and `e2e/desktop.ts` hard-code the migration count (5), so porting needs those counts updated (the five failing assertions in three test files, one more count in `data-transfer.test.ts` found by the diagnostic rerun, and the count in `e2e/desktop.ts`), and the shipped desktop database would gain one empty table.
- Rows marked `b58c6fc` ran on the last code commit of this task; rows marked with an earlier hash ran on that commit while it was the head (the red runs and the first migration runs), and are not repeated on `b58c6fc` except through the full suites above. The commit that adds these rows changes only `docs/WEB_BUILD_LOG.md`.

## Task 5 notes

- New: `src/core/ai/draft.ts`, `src/core/ai/notice.ts` and their unit test (byte-identical copies from desktop `4334cc6`), `src/server/ai/openai.ts`, `src/server/ai/usage.ts`, `src/server/ai/routes.ts`, table `binhi_ai_usage` and migration `0006_binhi_ai_usage.sql` (additive, reviewed marker on the first line), `src/client/ai/` (client, consent line, `/ai` page), `e2e/ai.ts` and `test:e2e:ai`. Four coordinated edits for the table: `src/server/db/schema.ts`, migration plus `_journal.json` and `0006_snapshot.json`, `tests/helpers.ts` truncate list, `tests/unit/migrations.test.ts` list. `docs/DATA_MODEL.md` got one row.
- Ships off. `BINHI_AI_ENABLED` accepts true, 1, false, 0 or empty; when on, `BINHI_OPENAI_API_KEY` must be 20+ characters (the error never quotes it). Daily caps `BINHI_AI_FREE_DAILY` 100 and `BINHI_AI_PAID_DAILY` 300. `BINHI_AI_ENDPOINT` is honoured only outside production and only for loopback `http:`. With AI off, `POST /api/ai/drafts` answers 403 `AI_DISABLED`, `GET /api/ai/status` answers disabled without reading the table, and the client shows no button, notice line, nav entry or banner.
- Model `gpt-6-luna`, `store: false`, `https://api.openai.com/v1/responses`, 30 s per call, 70 s per request, no retries, sentence 500 characters after trimming, UTC days. A reservation row is taken under two advisory locks (group and day, then user and day) before any OpenAI call; it is released only if OpenAI was never called, otherwise it counts as failed or cancelled with its tokens. A browser disconnect aborts the OpenAI call.
- Privacy: the table has no sentence, answer or document column; logs hold only usage id, outcome, HTTP status and token counts; no account id or email is sent to OpenAI.
- Notice text: the consent line, `/ai` page and editor banner use only `DRAFT_NOTICE` from `src/core/ai/notice.ts`. Nothing was copied from `docs/legal/DRAFT-ai-notice.md` or any other legal draft. The line does not yet say that the sentence goes to OpenAI through BINHI's server; approved wording is needed before AI is turned on. No terms-acceptance gate exists for AI.
- Not tested: the hosting proxy's behaviour on 4 to 70 s requests.
- Desktop: nothing is ported. If the AI tests were ever run in the desktop tree, the separate-connection tests need `BINHI_TEST_DATABASE_URL` set, or they try the desktop default on port 5432 (as happened once in this check, refused by authentication).
- Rows marked `844258a` ran on that head (code equal to `f13e601`; `844258a` adds only `docs/DATA_MODEL.md`). `2121d46` changes only `e2e/homepage-responsive.ts`. The commit that adds these rows changes only `docs/WEB_BUILD_LOG.md`.
