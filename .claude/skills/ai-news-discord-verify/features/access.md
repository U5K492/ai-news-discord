# Management access

## Sub-features

- `/health` is open and shows no secret
- Everything else needs the bearer token

## How to get to it (user POV)

`curl <Worker URL>/health`; the management CLI sends the token from the secrets file

## Driving it with curl

`<url>` is the address `app start` printed. `app status <id>` is the authorized counterpart.

## Journeys

### A wrong token changes nothing

- Precondition: a new run
- Steps: `curl -s -w ' %{http_code}\n' -X POST -H 'Authorization: Bearer wrong' <url>/run`, the same for `/preview` and `/resolve`, a GET to `/status`, one `/run` without the header, then `outbound`
- Expected: 401 each time; 0 Discord posts
- Failure: any other status, or any post

### Health is open

- Precondition: a new run
- Steps: `curl -s <url>/health`
- Expected: `ok`, `webhookConfigured` and `schedule`, and nothing else
- Failure: a webhook URL or a token in the answer

## Gotchas

- curl output is not saved by itself; append it to a file under the run's `evidence/`
