# BINHI service providers register (DRAFT)

**DRAFT. Not legal advice. Not reviewed by a lawyer. Not published.** Written 2026-12-06 by an AI assistant. The table layout follows the idea in an independent legal pack (v0.2, an unapproved draft). Only what the code and the project records show is filled in. "UNKNOWN" means nobody has checked yet. A provider is not listed as engaged by a contract unless someone has seen the contract.

Version: DRAFT-0.1

| Provider | What it does for BINHI | Data it gets | Role | Country or region | Contract or terms seen | Status |
|---|---|---|---|---|---|---|
| Replit | Hosts the app (Autoscale) and the PostgreSQL database | Everything users store, and logs | Service provider acting for us | UNKNOWN | Not seen | In use, not verified |
| OpenAI | AI drafting through the server, only when a user presses Send | The sentence typed and the built-in design descriptions; by design no account id or email is sent (the server route is built: `src/server/ai/openai.ts`, sent with `store: false`) | Service provider; whether it is a processor or a separate controller for abuse logs is for counsel | UNKNOWN | Not seen; the claim that API data is not used for training and may be kept up to 30 days for abuse checks comes from OpenAI's public statements and is not confirmed | Code exists; AI ships off; not in use until switched on |
| Google | Sign-in with Google, when a user chooses it | Identifier and email the user shares | Probably a separate controller | UNKNOWN | Google's terms, not reviewed | In use, not verified |
| Apple | Sign-in with Apple, when a user chooses it | Identifier and email the user shares | Probably a separate controller | UNKNOWN | Apple's terms, not reviewed | In use, not verified |
| Paddle (Paddle.com) | Merchant of record: sells the subscription, takes payments, collects tax, issues invoices | Customer and subscription ids, plan, payment status, the account email given at checkout; Paddle holds the card | Reseller and merchant of record; probably a separate controller (counsel to confirm) | UNKNOWN | Paddle's seller terms, not reviewed | Chosen 2026-12-12 (D-W5); not connected; billing ships off |
| Email sender | None | None | None | None | None | No email is sent by the app today. D-W9 may change this |
| Analytics or crash reporting | None | None | None | None | None | None loaded [CONFIRM at launch] |

## To do before launch

1. For each row, record the legal name of the company, the region where data is stored, and the terms or contract that apply. Mark "UNKNOWN" until someone has seen them.
2. For Replit, ask how long backups are kept and where.
3. For OpenAI, read the current API data-use terms, note the date, and set the account's data controls. Keep the retention sentence in the AI notice no stronger than OpenAI's own.
4. Decide with counsel which providers are separate controllers, and whether users must be told of overseas disclosure.
5. Publish only rows that are verified and active. Add a row, and tell users of material changes, before a new provider receives user data.
