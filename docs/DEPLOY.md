# Deploying the app

For the person who puts the app on a host (the author, on deploy day), or anyone running their own copy. **Nothing is deployed yet:** no service exists. On 1 Dec 2026 the owner filled in Render's new-service form as far as its last button and did not press it (step 2 lists what the form held). The terms of the two hosts named under "The pick" were read on 29 Nov 2026 (the pages are named there); the hosts under "Left out" were not read. Everything marked *unverified* is to be checked on the day.

## What the app needs from a host

- One container, or Python 3.11 with `requirements.txt`. One process: the allowances are counted in memory, so a second worker or instance would count on its own.
- HTTPS from the host (the app sends no HSTS) and outgoing HTTPS to the model gateway and, if voice is on, the speech provider.
- Settings as environment variables, kept secret by the host.
- **A plain address of its own.** The app refuses to be shown inside another page (`frame-ancestors 'none'` and `X-Frame-Options: DENY`, `app/web.py`). A host that wraps apps in a frame would show a blank page.

## The pick

**Render, free web service, built from the `Dockerfile`.** Read on 29 Nov 2026 (render.com/docs/free, and render.com/terms with its acceptable use policy):

- A free service spins down after 15 minutes without traffic. Waking takes about a minute, and a loading page is shown meanwhile.
- The disk is ephemeral: lost at every redeploy, restart and spin-down. "Render might restart a Free web service at any time."
- Each workspace gets 750 free instance hours a month; when they run out, its free services are suspended until the next month.
- The free page says: "Do not use them for production applications." So this is a demo host, and the README must say so when the link is added.
- Render may end or suspend an account "without notice and liability for any reason".
- The terms forbid sending or storing "Sensitive Data" through the service, defined to include "financial account information, including bank account numbers or other personally identifiable financial information". The app stores nothing and refuses account-number-like text, but it does take free text about a person's accounts. That is a residual risk (READINESS, host bullet).
- The user warrants that their content "will not violate any law or infringe any rights of any third party, including but not limited to any Intellectual Property Rights and privacy rights". That touches the quoted extracts (READINESS, extracts bullet).
- The new-service form, as the owner saw it on 1 Dec 2026, offered a Docker build of this repository's `Dockerfile` together with the Free plan, and a Singapore region. *Unverified* until its last button is pressed: whether that asks for a card (if it does, stop); and whether a free-plan build and start succeed for real.

A sleep or restart starts the in-memory allowances and the voice ledger's running total again, so the real hard stop for the model is the gateway's monthly cap, not the app's counters. For voice there is no hard stop outside the app unless the speech account has no payment card (step 7 below). Open the site once before a demo or the finals.

Fallback: **Hugging Face Spaces (Docker)**. Its terms of service were read on 29 Nov 2026 (huggingface.co/terms-of-service); the Spaces pages and its content policy were not, so everything about Spaces itself is *unverified*. The terms say it "may remove your Content at any time, at our sole discretion", and may "suspend or terminate your access to the Services anytime with or without cause, and at our own discretion, with or without notice". The user warrants "ownership, control, and responsibility for the Content" posted, and that it does not "infringe or misappropriate any rights of any person or entity". Give out the `*.hf.space` address, never the `huggingface.co` page (that page puts the app in a frame). It needs a second git remote and a header block at the top of that copy's `README.md`. It sleeps only after a long idle.

Left out, as I knew them (*unverified*): Fly.io and Railway (paid), Vercel and Netlify (no long-lived process, so the allowances cannot work), PythonAnywhere's free tier (WSGI only, and outgoing connections only to an allow-list), Google Cloud Run and Oracle's free server (a card at sign-up; the second also means running a server).

**If the sign-up asks for a card, stop.** The rule is completely free.

## Tested on the laptop (28 Nov 2026, run again 1 Dec 2026)

`docker build -t claim-navigator .`, then `docker run --rm -p 127.0.0.1:8000:8000 claim-navigator`. The image runs as a user that is not root; holds no `.env` (`.dockerignore` and named `COPY` folders; `app/test_deploy.py` keeps both); serves the page, `/privacy` and `/api/features` with the model off; with voice on and a speech address that does not exist, a silent clip got `upstream_error`, the ledger was written under `/data` by that user, and the log held only `voice upstream failed: UpstreamError`, with no access lines. On 1 Dec 2026 the image was built again from the current tree and run twice. With no settings: it ran as uid 10001, held no `.env`, answered `/`, `/privacy`, `/static/floor.js` and `/api/doc-info` with 200, said every extra and `intake` and `ask` were off in `/api/features`, and answered the two model routes with `503`. With `FEATURE_COUNTER_SHEET=1` and `FEATURE_GATHER=1` it said both were on, and a counter sheet came back (200, an HTML page of 41 KB); its log held only the four start-up lines. The first build had carried 70 test files and the node tests into the image, against the `Dockerfile`'s own comment; `.dockerignore` now keeps them out (`app/test_deploy.py` checks the lines). Under Docker's limits of 512 MB of memory and 0.1 of a processor (what I recall of Render's free instance, *unverified*) the container used about 39 MB, was not killed, and answered its first request 8 s after `docker run`. Not tested: any real host.

## Settings the host needs

Names only; the values go in the host's secret settings, never into a file in the repository.

| Setting | Value on the host |
|---|---|
| `LLM_API_URL`, `LLM_API_KEY` | The address and the **public** gateway key (cap 10,000). Without them the model is off and the rest works. These are the only names read: a setting with another name (for example `MODEL_API_KEY`) is ignored and the model stays off. |
| `MODEL_TRUSTED_PROXY_HOPS` | Start with `1`; step 5 below decides. Voice and the case copilot follow it. |
| `FEATURE_VOICE`, `FEATURE_COPILOT`, and the other `FEATURE_*` | `1` for each extra the author chooses to show. |
| `SPEECH_API_URL`, `SPEECH_MODEL`, `SPEECH_API_KEY` | Voice only. |
| `VOICE_LEDGER_PATH` | Already `/data/voice-ledger.json` in the image. The folder does not last on a free host. |
| `VOICE_LIMIT_USD`, `VOICE_PER_DAY`, `VOICE_PER_IP_PER_DAY` | My suggestion: `1`, `30`, `10`. The ledger and the counters start again at a restart, so the speech account's credit balance is a hard stop only if no payment card is on that account (step 7 below). |
| `PORT` | The host sets it. |

## Deploy day, in order

1. Whole suite green; `docker build` and a local run as above; READINESS up to date. Run the source drift check (`python -I -X utf8 corpus/tools/drift.py .`, with `OLOSTEP_API_KEY` in the laptop's `.env`; the key never goes to the host) and read its report: a changed file or a new document on a listing page means the corpus must be looked at before the link is published. It cannot see RBI's page or ICICI's files; look at those by hand (the last run is `docs/DRIFT-2026-12-01.md`).
2. Create the service from the repository. The form, as filled in on 1 Dec 2026: Docker, branch `main`, region Singapore, Free plan, auto-deploy off, health-check path left empty (the app has no `/healthz`; the address `/` answers 200 if one is wanted). One instance, no paid add-on. Type each setting's name and value by hand; never use "Add from .env" (the laptop's file holds the development key). MFA on the hosting, code and gateway accounts (*unverified* until the owners confirm).
3. Enter the settings above. The laptop's `.env` keeps the development key: a call from it shows `x-budget-cap-inr: 50000`; if it ever shows `10000`, the public key is in `.env` by mistake, so stop. The app cannot show which key it holds.
4. Open the live address. `/api/features` should say `intake` and `ask` are `true` and show only the extras that were switched on. Read one sample case and ask one question. Then, in a fresh browser profile, open the page, wait a few seconds, switch DevTools' Network panel to Offline and reload: the page should open from the copy the browser keeps of its own files (the host's HTTPS is what lets a browser keep one), and say the site could not be reached where it needs the server.
5. **Count addresses right** (this needs step 3's model key: with the model off, `/api/ask` answers `503` before it counts or checks anything). From one network, send nine questions with a long digit run, which are refused before the model is called and cost nothing: `for i in 1 2 3 4 5 6 7 8 9; do curl -s -o /dev/null -w "%{http_code} " -X POST https://<site>/api/ask -H "content-type: application/json" -d '{"question":"Can a nominee claim account 1234567890123456 at SBI?"}'; done`. Expect eight `422` and then `429`. From a second network (phone data), one more must give `422`, and a request with a made-up `X-Forwarded-For` header must not escape the `429`. All visitors refused together means `MODEL_TRUSTED_PROXY_HOPS` is too low; a made-up header that works means it is too high. Wait a minute before the next try.
6. Look at what the host's own logs keep and for how long (the app cannot control them), and that the app's log has no access lines (`--no-access-log` is in the `Dockerfile`).
7. If voice is on: open the live page, confirm the notice shows before the first recording, and make **no** live speech call without the owner's fresh go-ahead. The owner's console check of 29 Nov 2026 found: no tier or data-use setting is shown for the account, so the Standard setting stays *unverified* (the provider's policy lists Muse Voice Transcribe as a Standard model); a payment card is on the speech account, so its credit balance is not a hard stop and the provider may bill the card once the credit is used up; and the console lists the stored content but has no delete option. **Voice goes live only once one of these holds:** the card is removed from the speech account; or `VOICE_LIMIT_USD` is set at or below the free credit still left (read it, and its expiry date, in the console) and the owner accepts that a restart starts the ledger and the allowances again; or voice stays off. Repeat the check if anything on that account changes. The provider's geographic policy forbids making an integrated product available to, or knowingly permitting access by, users in 21 listed territories, among them China (including Hong Kong and Macau), Pakistan and Russia; India is not listed. The app cannot tell where a visitor is, so the voice notice must say it (see READINESS, Voice bullet), and the provider may suspend the key if it objects. Its acceptable-use policy also forbids using the service for "the unauthorized or unlicensed practice of any profession", financial and legal among them. The app answers only from the banks' and RBI's own documents and gives no legal or tax advice, but the provider's reading is the one that counts.
8. Only then publish the link. Say in the README that the service ends on 31 Dec.

## If something goes wrong

Remove `LLM_API_KEY` (the model goes off, the rest keeps working), set `FEATURE_VOICE` to anything but `1`, or suspend the service. The gateway's monthly cap stops the model's spending regardless; the speech credits stop voice's only if no payment card is on the speech account.

A visitor's browser holds a copy of the page's own files, made by the worker at `/sw.js`. A release that changes any file replaces that copy on the visitor's next visit, and they are shown the new files on the visit after (the worker's own text changes with every file it keeps, which is how the browser notices). A rollback to an older release does the same, in the other direction. Nothing can empty a visitor's copy at once, so a broken release is fixed by a new release; and while the host is down a visitor who holds the copy still sees the page, with its reading and question parts saying the site could not be reached.

## Shutdown, 31 Dec 2026

The gateway ends at 23:59 IST on 31 Dec (the model then switches off by itself). Delete the service. In the speech provider's console, revoke the speech key. That console lists the stored content but has no delete option (checked 29 Nov 2026), so the owner cannot delete it there; whether the provider deletes it on request is *unverified*. Delete the host account or its secrets.
