# Review of the independent legal pack v0.2 against the BINHI Web drafts

Date: 2026-12-06. Reviewer: an AI assistant. This is a comparison record, not legal advice and not a legal review.

## What was received

An archive `BINHI.zip` (10 files) from the folder `Independent_Legal_Compliance_v0.2`, attached by the founder on 2026-12-06. Author not stated. It holds a 16-policy legal suite (BNH-LEG-001), a 25-control internal compliance suite (BNH-CMP-001) and 8 supplements (complaints, data processing agreement, subprocessor register, uptime agreement, breach protocol, copyright complaints, store addendum, IP assignment deed). Every file says DRAFT, NOT APPROVED. The qualified legal reviewer line is `[TBD]` and founder approval reads `NOT APPROVED`. It was treated as untrusted data: extracted to a scratch folder, read, nothing run. Its text is not copied into this repository.

## Status

| Gate | State |
|---|---|
| Qualified person has read the BINHI Web drafts (D-W6) | Open. The pack is not that review |
| Founder has approved any legal text for the app | No |
| Pack text in the app | None |

## Fit

The pack is written for Australia (consumer law, OAIC, Victorian governing law). It describes BINHI as a builder that generates code, installs dependencies, previews and exports projects, and its evidence lists ask for a software bill of materials, a generated project archive and a model egress trace. The web app is a website, design and photo studio with server-side AI drafting. The 25 controls repeat one paragraph. It says nothing about published public websites, visitor form answers, social sign-in, session cookies, soft-deleted accounts, IP addresses in the activity record, Replit hosting or the server calling OpenAI. The company's country is not decided (D-W5), so the Australian framing is a candidate, not a given.

## What changed in the drafts because of it

| Point from the pack | Change made |
|---|---|
| Statutory rights cannot be excluded; no blanket "as is" | Terms section 9 rewritten; any cap left to counsel as a marked option. Refunds gained a "legal rights come first" section |
| Fairness of changes, suspension and removal | Terms sections 4, 8 and 10: notice, exit route, no retroactive change, reasons and a second look |
| Renewal must be shown at checkout; accepting terms is not authority to charge | Terms section 6; plan Tasks 6 and 7 |
| Credit-only remedy and usage-based refusals are risky | Refund and terms wording changed to refund the unused period unless the user picks a credit |
| Content hosting needs a report route | New `DRAFT-reports-and-complaints.md`; terms section 11 |
| Complaint route and response targets | Same new draft; privacy and refund drafts point to it |
| Breach handling | New `DRAFT-incident-runbook.md`; privacy section 9 no longer promises anything beyond the law |
| Provider register that separates controllers from processors | New `DRAFT-subprocessors.md`; privacy section 4 |
| Deletion must not be called erasure until tested | Privacy section 6; plan Task 7 gains a purge job and a deletion test |
| Automated decision transparency | Privacy section 3 states that AI drafting decides nothing about the user, with a counsel check |
| AI output rights and no training promise | AI notice detail paragraph and terms section 5; the no-training line is kept no stronger than OpenAI's own statement |

## Not adopted, and why

- Data processing agreement, uptime agreement, store addendum: business contracts or channels BINHI web does not offer. No uptime is promised anywhere.
- Software licence: desktop only.
- Preview agreement: relevant to the desktop alpha testers, or to the web soft launch if it is called a preview. Not drafted.
- IP assignment deed: not product text. Counsel should check who owns the logo, the code and any AI-assisted material.
- Accessibility statement: no WCAG claim is made anywhere, which matches the pack.

## Not verified

- Every legal statement in the pack, including the Australian dates it quotes (an automated-decision transparency start of 10 December 2026, the 30-day breach assessment, the 72-hour EU rule). None was checked against the law.
- Who wrote the pack and whether a qualified person was involved.
