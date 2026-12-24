# Delivery

## Sub-features

- One message per article, with mentions and Markdown neutralized
- An article is never posted twice
- Waits and retries on HTTP 429; stops the run at the first failed post

## How to get to it (user POV)

Cron three times a day, or `pnpm control <Worker URL> run`

## Driving it with app.mjs

`app run <id>` or `app cron <id>`, then `app outbound <id>` and `app status <id>`

## Journeys

### New articles are posted once each

- Precondition: a new run
- Steps: `run`, `cron`, `cron`, `outbound`, `status`
- Expected: 5 messages from `run`, 2 more from the first `cron`, none from the second; 7 `sent` entries, each with a `message_id`; `@everyone` arrives as `＠everyone`
- Failure: a URL appears in two messages, or a sent article is missing from the history

### Discord asks to slow down

- Precondition: a new run with `set discord=rate-limit-once`
- Steps: `run`, `outbound`
- Expected: one 429, then 5 messages with HTTP 200; `sent` is 5
- Failure: a message is lost or repeated after the 429

### Discord refuses

- Precondition: a new run with `set discord=reject`
- Steps: `run`, `outbound`, `status`, `set discord=ok`, `run`, `status`
- Expected: the first `run` stops after 1 post with exit 1 and leaves 1 `rejected`; the second posts 5, including that article
- Failure: the article stays unsent, or the first run goes on to other articles

### Discord fails halfway

- Precondition: a new run with `set discord=server-error-after-2`
- Steps: `run`, `outbound`, `status`
- Expected: exit 1; two messages with HTTP 200, then one 500 and no more posts; 2 `sent` and 1 `pending`
- Failure: a delivered article is not `sent`, or posting goes on after the 500

## Gotchas

- `cron` answers HTTP 200 even when delivery fails. Judge it by `outbound`, `status` and `worker.log`
