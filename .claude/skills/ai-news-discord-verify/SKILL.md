---
name: ai-news-discord-verify
description: Drive the ai-news-discord Worker through its management CLI and scheduled event, against a local stand-in for the feeds and Discord, and capture proof. Use before calling a change to feed selection, message format, delivery, history or the management API done. Not for docs-only changes.
---
# ai-news-discord-verify

Runs the real Worker in `wrangler dev` and drives it with the real management CLI (`scripts/control.ts`). Every outbound request the Worker makes ends at a local stand-in, so nothing reaches Discord or the public feeds.

All commands run from the repository root. `app` below means `node .claude/skills/ai-news-discord-verify/scripts/app.mjs`.

## Launch

```sh
pnpm install --frozen-lockfile
node .claude/skills/ai-news-discord-verify/scripts/app.mjs start
```

`start` prints `run: <id>`; pass that id to every other command. It returns only once the Worker answers and its outbound requests are seen arriving at this run's stand-in. Each run starts with an empty delivery history, its own ports and its own token.

If `start` exits 1 it has already cleaned up. The cause is in the `worker.log` it names: a build error in `src/`, or a broken install, which `pnpm install` can miss while reporting "Already up to date".

Never use `pnpm dev` for verification: it reads `.dev.vars`, which may hold a real webhook, and `run` would then post to a real channel. `start` passes `--env-file`, so `.dev.vars` is not read. Do not open `.dev.vars` or `.secrets.json`.

## Doctor

`app doctor <id>` changes nothing and answers whether the run is worth driving: its processes are alive, the port belongs to this run, the Worker holds the fake webhook, and an outbound request ends at the stand-in. Run it first when something looks off. Several runs can go side by side.

The Worker reloads when `src/` changes, and the history survives the reload. Start a new run when a journey needs an empty history.

## Drive

| Command | What it does |
|---|---|
| `app preview <id>` / `app run <id>` / `app status <id>` | The management CLI, as an operator uses it |
| `app resolve-sent <id> <article URL>` / `app resolve-not-sent <id> <article URL>` | Settle a pending article |
| `app cron <id>` | Fire the scheduled event |
| `app set <id> discord=ok` | How Discord answers: `ok`, `rate-limit-once`, `reject` (403), `server-error` (500) or `server-error-after-2` (two posts succeed, then 500). Applies to every post until the next `set` |
| `app set <id> failFeeds=openai.com,github.com` | Make feeds answer 503; `failFeeds=none` restores them |
| `app outbound <id>` | The messages Discord received, and the count of other requests |

Pick the features your change touches from `features/README.md` and follow their journeys. Then try to break the change itself: run it twice, make Discord fail halfway, drop every feed, feed it an odd title.

For an odd title, edit `FEEDS` in `.claude/skills/ai-news-discord-verify/scripts/stand-in.mjs` before `start`, since the stand-in is read once at launch, and revert it afterwards. Change an item other than the first `openai.com` one, which has a duplicate that would replace it.

## Evidence

Saved under `.wrangler/verify/<id>/evidence/`, which git ignores:

- `NN-<command>.txt`: the output of each CLI call with its exit code, and of each `cron` and `set`, in order. `doctor` and `outbound` only print
- `outbound.jsonl`: every request the Worker sent, with the body and the status it got back
- `worker.log`: the Worker's own log

A delivery is proved by two things together: the message in `app outbound` and the state in `app status`. The CLI's `sent` count alone is not proof. Report which journeys you drove, what you saw and the evidence path.

What this does not prove: that Discord or the live feeds accept the requests, and that Cloudflare fires the cron on time. `pnpm preview` reads the live feeds without posting.

## Cleanup

`app stop <id>`, also after a failed journey. It stops only this run's processes, checks that they are gone and the ports are closed, and removes the state with the token. The evidence stays. A failed `start` cleans up after itself. If `stop` exits 1, it names what is still alive.

## Features

See `features/README.md`.
