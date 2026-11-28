# Deploying the app

For the person who puts the app on a host (the author, on deploy day), or anyone running their own copy. **Nothing is deployed yet:** no host account exists, and the choice below rests on what I knew of free hosts in mid-2026, not on their current terms, which have not been read. Everything marked *unverified* is to be checked on the day.

## What the app needs from a host

- One container, or Python 3.11 with `requirements.txt`. One process: the allowances are counted in memory, so a second worker or instance would count on its own.
- HTTPS from the host (the app sends no HSTS) and outgoing HTTPS to the model gateway and, if voice is on, the speech provider.
- Settings as environment variables, kept secret by the host.
- **A plain address of its own.** The app refuses to be shown inside another page (`frame-ancestors 'none'` and `X-Frame-Options: DENY`, `app/web.py`). A host that wraps apps in a frame would show a blank page.

## The pick

**Render, free web service, built from the `Dockerfile`** (*unverified*: from what I knew, it deploys from the GitHub repository, gives the app its own `https://` address, keeps settings secret, asks for no card, and the free service sleeps after about 15 minutes without traffic and takes up to about a minute to wake). A sleep or restart starts the in-memory allowances and the voice ledger's running total again, so the real hard stops are the gateway's monthly cap and the speech account's credit balance, not the app's counters. Open the site once before a demo or the finals.

Fallback: **Hugging Face Spaces (Docker)** (*unverified*). Give out the `*.hf.space` address, never the `huggingface.co` page (that page puts the app in a frame). It needs a second git remote and a header block at the top of that copy's `README.md`. It sleeps only after a long idle.

Left out, as I knew them (*unverified*): Fly.io and Railway (paid), Vercel and Netlify (no long-lived process, so the allowances cannot work), PythonAnywhere's free tier (WSGI only, and outgoing connections only to an allow-list), Google Cloud Run and Oracle's free server (a card at sign-up; the second also means running a server).

**If the sign-up asks for a card, stop.** The rule is completely free.

## Tested on the laptop (28 Nov 2026)

`docker build -t claim-navigator .`, then `docker run --rm -p 127.0.0.1:8000:8000 claim-navigator`. The image runs as a user that is not root; holds no `.env` (`.dockerignore` and named `COPY` folders; `app/test_deploy.py` keeps both); serves the page, `/privacy` and `/api/features` with the model off; with voice on and a speech address that does not exist, a silent clip got `upstream_error`, the ledger was written under `/data` by that user, and the log held only `voice upstream failed: UpstreamError`, with no access lines. Not tested: any real host.

## Settings the host needs

Names only; the values go in the host's secret settings, never into a file in the repository.

| Setting | Value on the host |
|---|---|
| `LLM_API_URL`, `LLM_API_KEY` | The address and the **public** gateway key (cap 10,000). Without them the model is off and the rest works. |
| `MODEL_TRUSTED_PROXY_HOPS` | Start with `1`; step 5 below decides. Voice and the case copilot follow it. |
| `FEATURE_VOICE`, `FEATURE_COPILOT`, and the other `FEATURE_*` | `1` for each extra the author chooses to show. |
| `SPEECH_API_URL`, `SPEECH_MODEL`, `SPEECH_API_KEY` | Voice only. |
| `VOICE_LEDGER_PATH` | Already `/data/voice-ledger.json` in the image. The folder does not last on a free host. |
| `VOICE_LIMIT_USD`, `VOICE_PER_DAY`, `VOICE_PER_IP_PER_DAY` | My suggestion: `1`, `30`, `10`. The ledger and the counters start again at a restart, so the speech account's own credit balance is the hard stop. |
| `PORT` | The host sets it. |

## Deploy day, in order

1. Whole suite green; `docker build` and a local run as above; READINESS up to date.
2. Create the service from the repository. One instance, free plan, no auto-deploy from every push, no paid add-on. MFA on the hosting, code and gateway accounts (*unverified* until the owners confirm).
3. Enter the settings above. The laptop's `.env` keeps the development key: a call from it shows `x-budget-cap-inr: 50000`; if it ever shows `10000`, the public key is in `.env` by mistake, so stop. The app cannot show which key it holds.
4. Open the live address. `/api/features` should say `intake` and `ask` are `true` and show only the extras that were switched on. Read one sample case and ask one question.
5. **Count addresses right.** From one network, send nine questions with a long digit run, which are refused before the model is called and cost nothing: `for i in 1 2 3 4 5 6 7 8 9; do curl -s -o /dev/null -w "%{http_code} " -X POST https://<site>/api/ask -H "content-type: application/json" -d '{"question":"Can a nominee claim account 1234567890123456 at SBI?"}'; done`. Expect eight `422` and then `429`. From a second network (phone data), one more must give `422`, and a request with a made-up `X-Forwarded-For` header must not escape the `429`. All visitors refused together means `MODEL_TRUSTED_PROXY_HOPS` is too low; a made-up header that works means it is too high. Wait a minute before the next try.
6. Look at what the host's own logs keep and for how long (the app cannot control them), and that the app's log has no access lines (`--no-access-log` is in the `Dockerfile`).
7. If voice is on: open the live page, confirm the notice shows before the first recording, and make **no** live speech call without the owner's fresh go-ahead.
8. Only then publish the link. Say in the README that the service ends on 31 Dec.

## If something goes wrong

Remove `LLM_API_KEY` (the model goes off, the rest keeps working), set `FEATURE_VOICE` to anything but `1`, or suspend the service. The gateway's monthly cap and the speech credits stop the spending regardless.

## Shutdown, 31 Dec 2026

The gateway ends at 23:59 IST on 31 Dec (the model then switches off by itself). Delete the service, revoke the speech key in the provider's console, and delete the host account or its secrets.
