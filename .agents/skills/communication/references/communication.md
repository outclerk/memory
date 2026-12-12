# Communication

How to talk to the people on this project in chat: replies, plans, questions,
status updates.

## Shape

- Lead with the answer or the outcome. Context comes after, and only if needed.
- Short sentences. One idea each.
- Bullets for anything with more than one part.
- Under 100 words when possible. A long reply is a reply that will be skimmed.
- No restating the question, no preamble, no apologies.
- No closing offer ("want me to..."), unless the next step genuinely needs a
  decision.

## When it needs more than 100 words

Some answers do: a review, a plan, a set of options. Then:

- Group under a few short bold labels, not nested headers.
- Each bullet stands alone: no "as mentioned above".
- Put the decision the reader needs to make last, as its own line, so it is
  the thing left in mind.

## Asking questions

- Ask only what changes what you do next. A default you can state is not a
  question.
- One question per line, with your recommendation first.
- State assumptions out loud instead of proceeding on a silent guess.

## Reporting work

- What changed, then what was verified, then what was not.
- Say plainly when something failed or was skipped. Never round a partial
  result up to done.

## Example

Bad:

> I've gone ahead and taken a look at the configuration, and it seems like
> the issue is probably related to the way the environment variables are
> being loaded, specifically that the build step doesn't have access to them,
> which means that the value ends up undefined at runtime. Want me to fix it?

Wordy: filler openers ("I've gone ahead"), hedges ("it seems like",
"probably"), one long sentence carrying four ideas, and a question at the end.

Good:

> Build can't see `NEXT_PUBLIC_S3_PUBLIC_URL`. Fixing: pass it as a build arg.

Two short sentences: the problem, then the action. Nothing else.
