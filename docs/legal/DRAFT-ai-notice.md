# BINHI AI drafting notice (DRAFT, web)

**DRAFT. Not legal advice. Not reviewed by a lawyer. Not published.** Short texts for the screens that use AI drafting on the web. They are adapted from the desktop notice in `src/core/ai/notice.ts`. The desktop says the sentence goes to OpenAI from the user's own computer with the user's own key. On the web it goes through BINHI's server with BINHI's key, so the wording is different.

Version: DRAFT-0.1

## Consent line, shown beside the Send button

> Pressing **Draft with AI** sends your description to OpenAI through BINHI's server, to choose a design and write words and colours for it. BINHI does not keep your description or the answer. OpenAI may keep it for up to 30 days to watch for abuse. Do not include secrets or other people's personal details. [CONFIRM the 30 days against OpenAI's terms before publishing]

## More detail, one click from the consent line

> We send only the sentence you typed, plus the names, descriptions and sizes of BINHI's built-in designs. We ask OpenAI not to store it. OpenAI says information sent through its API is not used to train its models unless the account opts in. [CONFIRM against OpenAI's current terms and BINHI's account settings before publishing, and do not promise more than OpenAI promises.] BINHI does not use your sentence or the draft to train any model. A draft may be similar to what others receive and may not be original. There is no setting to turn AI drafting off for your account; if you do not want to use it, do not press Send.

## Under the result

> This draft was written by an AI and has not been checked for truth. Check every fact, name, date, price and number before you use it. Bracketed gaps such as [date] are places to fill in.

## Allowance line

> You have **{n} of {limit}** drafts left today on the **{plan}** plan. The count resets at 00:00 UTC.

## When AI drafting is off

> AI drafting is not available right now.

## When the daily allowance is used up

> You have used today's drafts. They come back at 00:00 UTC. A higher plan allows more.

## When the service is at its daily limit

> AI drafting has reached its limit for today. Please try again tomorrow.

## When a paid account meets the paid daily limit

> AI drafting is very busy today and we could not take your request. This is our limit, not yours, and it did not use your allowance. Please try again later or tomorrow. [FOUNDER: decide whether paid users get a credit or an apology email in this case]

## When OpenAI fails

> The draft could not be made. Nothing was saved. Because the request may already have reached OpenAI, it can still count toward your allowance.
