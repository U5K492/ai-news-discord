# Recovery

## Sub-features

- An article whose result is unknown stays `pending` and is not posted again by itself
- An operator settles it as sent or not sent

## How to get to it (user POV)

`pnpm control <Worker URL> status`, look at the channel, then `resolve-sent` or `resolve-not-sent` with the article URL

## Driving it with app.mjs

`app set <id> discord=server-error` makes a pending article; `app resolve-not-sent <id> <article URL>` settles it

## Journeys

### Not sent, so it is retried

- Precondition: a new run with `set discord=server-error`
- Steps: `run`, `status`, `set discord=ok`, `run`, `resolve-not-sent https://example.org/openai/agent`, `run`, `outbound`
- Expected: 1 `pending` after the first `run`; the second `run` does not post that article; the third does
- Failure: the pending article is posted before it is resolved, or never after

### Sent, so it is left alone

- Precondition: a new run with `set discord=server-error`
- Steps: `run`, `set discord=ok`, `resolve-sent https://example.org/openai/agent`, `run`, `outbound`
- Expected: the only message with that URL is the one that got HTTP 500
- Failure: it is posted again

### Nothing to settle

- Precondition: any run where the article is not pending
- Steps: `resolve-sent https://example.org/openai/agent`
- Expected: an error and exit 1; the history is unchanged
- Failure: a `sent` or `rejected` entry changes

## Gotchas

- `outbound` also lists posts that failed. Read the HTTP status on the `---` line before counting a message as delivered
