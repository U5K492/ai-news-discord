# Preview

## Sub-features

- Selects relevant articles from the last 48 hours, at most 5 per run and 2 per source
- Shows the exact messages and names the feeds that failed

## How to get to it (user POV)

`pnpm control <Worker URL> preview`

## Driving it with app.mjs

`app preview <id>`, then `app outbound <id>`

## Journeys

### Candidates are shown and nothing is posted

- Precondition: a new run
- Steps: `preview`, `outbound`, `status`
- Expected: 5 articles; `https://example.org/openai/agent` once, without `utm_source`; `https://arxiv.org/abs/2612.00001` without `v2`; 0 Discord posts; empty history
- Failure: `openai/old`, `openai/third` or `deepmind/off-topic` is listed, anything is posted, or history is written

### One feed is down

- Precondition: a new run with `set failFeeds=openai.com`
- Steps: `preview`
- Expected: articles from the other feeds; `failures` is `["OpenAI News"]`, and every message names it
- Failure: the command fails, or the failed feed is not named

### Every feed is down

- Precondition: a new run with `set failFeeds=openai.com,deepmind.google,huggingface.co,rss.arxiv.org,github.com`
- Steps: `preview`
- Expected: an error and exit 1
- Failure: an empty success

## Gotchas

- A feed added to `src/sources.ts` gets 404 from the stand-in and shows up in `failures` until `scripts/stand-in.mjs` has an entry for its host
