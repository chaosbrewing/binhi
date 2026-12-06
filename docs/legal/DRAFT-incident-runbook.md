# BINHI security incident and data breach runbook (DRAFT, internal)

**DRAFT. Not legal advice. Not reviewed by a lawyer. Internal, not for the app.** Written 2026-12-06 by an AI assistant, shaped by the headings of an independent legal pack (v0.2, an unapproved draft; none of its wording is copied). Deadlines depend on the country and are for counsel to confirm. Everything in [square brackets] is open.

Version: DRAFT-0.1

## When to use it

Any sign that someone who should not have it may have seen, changed or lost user data: a leaked secret, a database exposed, a stolen laptop with access, an account takeover, a mis-sent export, a provider telling us of a breach, a user reporting that they can see someone else's content.

## Steps

1. **Write down the time and what you know.** Use the incident log below. Name one person in charge: [INCIDENT LEAD].
2. **Contain.** Stop the harm first. Examples: rotate the secret that leaked (Replit secrets: OpenAI key, session secret, provider keys and webhook secret); turn off the affected flag (`BINHI_AI_ENABLED`, `BINHI_BILLING_ENABLED`); unpublish a site; revoke sessions by clearing the sessions table; take the app offline. Do not delete evidence.
3. **Keep evidence.** Save logs, the time line and screenshots in a restricted place. Do not put real user data or secrets in the log.
4. **Assess.** What information, whose, how many people, was it seen or only exposed, can it cause serious harm to them, has the harm been undone. Kinds of data BINHI holds: emails, name, hashed passwords, sign-in provider ids, site content, uploaded files, visitor form answers, IP addresses in the activity record, plan and payment ids but no card numbers.
5. **Decide who must be told, and by when.** This is counsel's call and depends on the country of the company and of each person affected. For reference only, what the independent pack says, not verified by us: under the Australian scheme a suspected eligible breach is assessed as quickly as possible and within 30 days of suspicion, and the regulator and people are told as soon as practicable once it is an eligible breach, without waiting for day 30; under the EU rules the supervisory authority is told within 72 hours of awareness unless the risk is unlikely, and people are told without undue delay when the risk is high. [COUNSEL: confirm which apply.]
6. **Tell people.** Plain words: what happened, what was involved, what we have done, what they should do, who to contact. No blame, no technical noise.
7. **Tell providers if they are involved.** Replit, OpenAI, the payment provider, Google or Apple.
8. **Fix and review.** Fix the cause, add a test, write a short review within [14] days, and update this runbook.

## Incident log (copy per incident)

| Field | Entry |
|---|---|
| Incident id | |
| First noticed, by whom | |
| What happened | |
| Data and people affected | |
| Contained at | |
| Assessed by, at | |
| Told: regulator, people, providers | who, when, how |
| Cause and fix | |
| Review done on | |

## Before launch

- Hold a practice run: pretend the OpenAI key was posted publicly. Time how long it takes to rotate it in Replit and turn AI off. Record the time.
- Check that [INCIDENT LEAD] and a stand-in have access to the Replit account, the database snapshot tool and the provider dashboard.
- Check that [SECURITY ADDRESS] receives mail and someone reads it.
