# Deploying the app

For the person who puts the app on a host (the author, on deploy day), or anyone running their own copy. **Nothing is deployed yet:** no service exists. On 1 Dec 2026 the owner filled in Render's new-service form as far as its last button and did not press it (step 2 lists what the form held). Render's terms were read on 29 Nov 2026 and Hugging Face's Spaces overview page on 2 Dec 2026 (both are named under "The pick"); the hosts under "Left out" were not read. Everything marked *unverified* is to be checked on the day.

## What the app needs from a host

- One container, or Python 3.11 with `requirements.txt`. One process: the allowances are counted in memory, so a second worker or instance would count on its own.
- HTTPS from the host (the app sends no HSTS) and outgoing HTTPS to the model gateway and, if voice is on, the speech provider.
- Settings as environment variables, kept secret by the host.
- **A plain address of its own.** The app refuses to be shown inside another page (`frame-ancestors 'none'` and `X-Frame-Options: DENY`, `app/web.py`). A host that wraps apps in a frame would show a blank page.

## The pick

**Render, free web service, built from the `Dockerfile`.** Read on 29 Nov 2026 (render.com/docs/free, and render.com/terms with its acceptable use policy):

- A free service spins down after 15 minutes without traffic. Waking takes about a minute, and a loading page is shown meanwhile.
- The disk is ephemeral: lost at every redeploy, restart and spin-down. "Render might restart a Free web service at any time."
- Each workspace gets 750 free instance hours a month; when they run out, its free services are suspended until the next month. A service kept awake all day (step 8 below) uses about 744 of them in a 31-day month, so it needs a workspace of its own: a second always-awake service in the same workspace would use the 750 up by the middle of the month, and both would be suspended.
- The free page says: "Do not use them for production applications." So this is a demo host, and the README must say so when the link is added.
- Render may end or suspend an account "without notice and liability for any reason".
- The terms forbid sending or storing "Sensitive Data" through the service, defined to include "financial account information, including bank account numbers or other personally identifiable financial information". The app stores nothing and refuses account-number-like text, but it does take free text about a person's accounts. That is a residual risk (READINESS, host bullet).
- The user warrants that their content "will not violate any law or infringe any rights of any third party, including but not limited to any Intellectual Property Rights and privacy rights". That touches the quoted extracts (READINESS, extracts bullet).
- The new-service form, as the owner saw it on 1 Dec 2026, offered a Docker build of this repository's `Dockerfile` together with the Free plan, and a Singapore region. *Unverified* until its last button is pressed: whether that asks for a card (if it does, stop); and whether a free-plan build and start succeed for real.

A sleep or restart starts the in-memory allowances and the voice ledger's running total again, so the real hard stop for the model is the gateway's monthly cap, not the app's counters. For voice there is no hard stop outside the app unless the speech account has no payment card (step 7 below). Open the site once before a demo or the finals.

**Hugging Face Spaces is not a fallback.** Its overview page (huggingface.co/docs/hub/spaces-overview, read on 2 Dec 2026) says: "Gradio and Docker Spaces run on compute and require a paid plan to create: PRO for personal accounts, Team or Enterprise for organizations." Only Static Spaces are free, and this app needs a running server, so a Space would break the rule that hosting is completely free.

Left out, as I knew them (*unverified*): Fly.io and Railway (paid), Vercel and Netlify (no long-lived process, so the allowances cannot work), PythonAnywhere's free tier (WSGI only, and outgoing connections only to an allow-list), Google Cloud Run and Oracle's free server (a card at sign-up; the second also means running a server).

**If the sign-up asks for a card, stop, and ship without a live link.** The rule is completely free, and a live link is optional for the submission (what it requires is the public repository with its README and setup steps, and the demo video). The README then says there is no live link.

## Tested on the laptop (28 Nov 2026, run again 1 Dec 2026)

`docker build -t claim-navigator .`, then `docker run --rm -p 127.0.0.1:8000:8000 claim-navigator`. The image runs as a user that is not root; holds no `.env` (`.dockerignore` and named `COPY` folders; `app/test_deploy.py` keeps both); serves the page, `/privacy` and `/api/features` with the model off; with voice on and a speech address that does not exist, a silent clip got `upstream_error`, the ledger was written under `/data` by that user, and the log held only `voice upstream failed: UpstreamError`, with no access lines. On 1 Dec 2026 the image was built again from the current tree and run twice. With no settings: it ran as uid 10001, held no `.env`, answered `/`, `/privacy`, `/static/floor.js` and `/api/doc-info` with 200, said every extra and `intake` and `ask` were off in `/api/features`, and answered the two model routes with `503`. With `FEATURE_COUNTER_SHEET=1` and `FEATURE_GATHER=1` it said both were on, and a counter sheet came back (200, an HTML page of 41 KB); its log held only the four start-up lines. The first build had carried 70 test files and the node tests into the image, against the `Dockerfile`'s own comment; `.dockerignore` now keeps them out (`app/test_deploy.py` checks the lines). Under Docker's limits of 512 MB of memory and 0.1 of a processor (what I recall of Render's free instance, *unverified*) the container used about 39 MB, was not killed, and answered its first request 8 s after `docker run`. Not tested: any real host. Since then (2 Dec 2026) the image has gained the `decode` folder, the letter reader that `app/llm.py` imports at start-up; `app/test_deploy.py` keeps it in the `COPY` list, but the image has not been built again, so the first build on deploy day is its first test.

## Settings the host needs

Names only; the values go in the host's secret settings, never into a file in the repository.

| Setting | Value on the host |
|---|---|
| `LLM_API_URL`, `LLM_API_KEY` | The address and the **public** gateway key (cap 10,000). Without them the model is off and the rest works. These are the only names read: a setting with another name (for example `MODEL_API_KEY`) is ignored and the model stays off. |
| `MODEL_TRUSTED_PROXY_HOPS` | Start with `1`; step 5 below decides. Voice and the case copilot follow it. |
| `MODEL_PER_DAY` | `60` (the default is 100). The public key allows 3,000 gateway requests a month, about 111 a day over the 27 days from 5 Dec to 31 Dec. A reading or a question costs 1 request when the model's first reply is usable and up to 4 when it is not or the gateway is busy; a copilot question costs 1 to 4, and 8 at the worst. Keep about 400 requests back for the deploy-day checks and the recording; 60 a day at an average of 1.5 requests is 90 a day, 2,430 in 27 days, and the 19 Dec finals get a full day's allowance. The averages are assumptions, not measurements. |
| `MODEL_PER_IP_PER_DAY`, `MODEL_PER_IP_PER_MIN` | Leave the defaults (30 and 8). **On a recording day only,** set `MODEL_PER_IP_PER_DAY` and `MODEL_PER_DAY` to `300`, because one phone makes far more than 30 calls in a day of takes (those calls come out of the reserve above); put both back afterwards. Saving a changed setting restarts the service and starts the in-memory counts again (*unverified* until done). |
| `FEATURE_VOICE`, `FEATURE_COPILOT`, and the other `FEATURE_*` | `1` for each extra the author chooses to show. |
| `SPEECH_API_URL`, `SPEECH_MODEL`, `SPEECH_API_KEY` | Voice only. |
| `OLOSTEP_API_KEY` | Optional: the page watch (a line under each plan about when the bank's pages were last checked). Without it the page shows no such line and nothing else changes. If the Olostep dashboard lets you make a second key, make one for the host, so that it can be revoked alone (whether it does is *unverified*): the key can spend the account's credits and change its monitors, so a leak from the host would reach both. Reading the monitors' records costs no credits (checked 2 Dec 2026). |
| `OLOSTEP_DAILY_READ` | Optional, with `OLOSTEP_API_KEY`: set to `1` to let the server read the 7 SBI and HDFC source files through Olostep once a day and soon after each start, so that the page can stamp each source line with the day its words were last found again. **It spends credits**: about 7 a day when every first reading is good, at most 40 in a run, and no run starts with fewer than 1,000 credits left. A restart reads again, so a host that restarts often spends more (the floor and the cap bound it). Unset means no daily read and no credits spent; the by-hand stamps (ICICI and RBI) still show. |
| `VOICE_LEDGER_PATH` | Already `/data/voice-ledger.json` in the image. The folder does not last on a free host. |
| `VOICE_LIMIT_USD`, `VOICE_PER_DAY`, `VOICE_PER_IP_PER_DAY` | `10` (the owner's own choice, 3 Dec 2026), then `30` and `10` (my suggestion). The ledger and the counters start again at a restart, so the speech account's credit balance is a hard stop only if no payment card is on that account (step 7 below). |
| `PORT` | The host sets it. |

## Deploy day, in order

1. Whole suite green; `docker build` and a local run as above; READINESS up to date. Run the source drift check (`python -I -X utf8 corpus/tools/drift.py .`, with `OLOSTEP_API_KEY` in the laptop's `.env`; the drift check runs on the laptop, and the host's own key for the page watch is a separate setting, see the table above) and read its report: a changed file or a new document on a listing page means the corpus must be looked at before the link is published. It cannot see RBI's page or ICICI's files; look at those by hand (the last run is `docs/DRIFT-2026-12-01.md`).
2. Create the service from the repository (Render's dashboard, New, Web Service). Render builds what is on GitHub's `main`, so push the frozen commit first. The form, as filled in on 1 Dec 2026:

   | Field | Enter |
   |---|---|
   | Name | `claim-navigator`, in lowercase |
   | Workspace | one of its own (see the hours under "The pick") |
   | Language | Docker |
   | Branch | `main` |
   | Region | Singapore |
   | Instance type | Free, one instance, no paid add-on |
   | Environment variables | the settings below, each name and value typed by hand; delete every blank row; never use "Add from .env" (the laptop's file holds the development key) |
   | Health Check Path | leave empty (the app has no `/healthz`; the address `/` answers 200 if one is wanted) |
   | Auto-Deploy | Off |

   MFA on the hosting, code and gateway accounts (*unverified* until the owners confirm).
3. Enter the settings above. The laptop's `.env` keeps the development key: a call from it shows `x-budget-cap-inr: 50000`; if it ever shows `10000`, the public key is in `.env` by mistake, so stop. The app cannot show which key it holds.
4. Open the live address. `/api/features` should say `intake` and `ask` are `true` and show only the extras that were switched on. With `OLOSTEP_API_KEY` set it also says `freshness` is `true`, and `/api/freshness` lists the banks the watch could read (the first answer can take up to five seconds); a bank shown as `changed` means a page of its moved since the monitors began, so read that page before publishing the link. `checks` is `true` whenever the app is started by `app/serve.py` (the by-hand stamps need no key); with `OLOSTEP_DAILY_READ=1` as well, two to three minutes after the start `GET /api/checks` lists the 7 live sources with today's day and no ids in `bad`, and the Olostep dashboard shows about 7 credits spent. Read one sample case and ask one question. Then, in a fresh browser profile, open the page, wait a few seconds, switch DevTools' Network panel to Offline and reload: the page should open from the copy the browser keeps of its own files (the host's HTTPS is what lets a browser keep one), and say the site could not be reached where it needs the server.
5. **Count addresses right** (this needs step 3's model key: with the model off, `/api/ask` answers `503` before it counts or checks anything). From one network, send nine questions with a long digit run, which are refused before the model is called and cost nothing: `for i in 1 2 3 4 5 6 7 8 9; do curl -s -o /dev/null -w "%{http_code} " -X POST https://<site>/api/ask -H "content-type: application/json" -d '{"question":"Can a nominee claim account 1234567890123456 at SBI?"}'; done`. Expect eight `422` and then `429`. From a second network (phone data), one more must give `422`, and a request with a made-up `X-Forwarded-For` header must not escape the `429`. All visitors refused together means `MODEL_TRUSTED_PROXY_HOPS` is too low; a made-up header that works means it is too high. Wait a minute before the next try.
6. Look at what the host's own logs keep and for how long (the app cannot control them), and that the app's log has no access lines (`--no-access-log` is in the `Dockerfile`).
7. If voice is on: open the live page, confirm the notice shows before the first recording, and make **no** live speech call without the owner's fresh go-ahead. The owner's console check of 29 Nov 2026 found: no tier or data-use setting is shown for the account, so the Standard setting stays *unverified* (the provider's policy lists Muse Voice Transcribe as a Standard model); a payment card is on the speech account, so its credit balance is not a hard stop and the provider may bill the card once the credit is used up; and the console lists the stored content but has no delete option. **Voice goes live only once one of these holds:** the card is removed from the speech account; or `VOICE_LIMIT_USD` is set at or below the free credit still left (read it, and its expiry date, in the console) and the owner accepts that a restart starts the ledger and the allowances again; or voice stays off. **State on 3 Dec 2026:** the console's billing page shows 149.53 USD of free credit left and no expiry date, and the card is still the default payment method (billing is due at Rs 1,000 or on 1 Jan 2027). The owner read that and decided on 3 Dec 2026 that voice goes on at the public host and that they take the risk, with `VOICE_LIMIT_USD=10`, which is below the credit left; so the second condition holds by the owner's own acceptance. It does not make the spend zero: the card could be billed if the credit expired unseen or ran out, and a restart starts the ledger and the allowances again. Repeat the check if anything on that account changes. The provider's geographic policy forbids making an integrated product available to, or knowingly permitting access by, users in 21 listed territories, among them China (including Hong Kong and Macau), Pakistan and Russia; India is not listed. The app cannot tell where a visitor is, so the voice notice must say it (see READINESS, Voice bullet), and the provider may suspend the key if it objects. Its acceptable-use policy also forbids using the service for "the unauthorized or unlicensed practice of any profession", financial and legal among them. The app answers only from the banks' and RBI's own documents and gives no legal or tax advice, but the provider's reading is the one that counts.
8. **Keep it awake.** Render sleeps a free service after 15 minutes without traffic, and the next visitor then waits about a minute. Once the live address works, add one monitor at UptimeRobot (uptimerobot.com). Its free plan checks every 5 minutes at the shortest, as far as I know (*unverified*: the sign-up page decides; a longer interval than 14 minutes would not keep the service awake):

   | Field | Enter |
   |---|---|
   | Monitor type | HTTP(s) |
   | Name | `claim-navigator` |
   | URL | `https://<the live address>/api/features` |
   | Interval | 5 minutes, or the shortest the free plan offers (never above 14) |
   | Method | GET (a HEAD works too: since 2 Dec 2026 the app answers a HEAD like the GET it stands for) |
   | Alert contact | the owner's own email, so that a site that is down is noticed |

   `/api/features` is small, calls no model and counts against no allowance. Whether Render's terms allow keep-alive requests was not checked (*unverified*). The monitor keeps the one instance awake all month, which is why it needs a workspace of its own (see the hours under "The pick"); the in-memory allowances and the voice ledger's total then start again at a restart or a deploy, not at each sleep.
9. Only then publish the link. Say in the README that the service ends on 31 Dec and that it is a demo instance on a free host, which can restart at any time and starts the in-memory counts again.

## If something goes wrong

Remove `LLM_API_KEY` (the model goes off, the rest keeps working), remove `OLOSTEP_API_KEY` (the page watch and the daily read go off, and the line under each plan goes with the watch), unset `OLOSTEP_DAILY_READ` (no more credits are spent; readings already made go at the next restart or after three days), set `FEATURE_VOICE` to anything but `1`, or suspend the service. The gateway's monthly cap stops the model's spending regardless; the speech credits stop voice's only if no payment card is on the speech account.

The image installs its libraries with `pip install --require-hashes`: `requirements.txt` lists the SHA-256 of every file each library may come from (taken 2 Dec 2026). A build log that stops with `THESE PACKAGES DO NOT MATCH THE HASHES` means a file at the package index is not the one that was looked up, or a line of the file was edited: do not deploy that build, and do not copy a hash from the log into the file to make it pass. A person has to compare the file with the index's page for that version (`https://pypi.org/pypi/<name>/<version>/json`). A log that stops with `No matching distribution found` means the host's platform has no listed wheel; the image is Python 3.11 on Linux x86-64, for which all 14 libraries were found on 2 Dec 2026. The image was not built with the hashes before the first deploy (Docker was not running on the author's laptop), so this first build is the check.

A visitor's browser holds a copy of the page's own files, made by the worker at `/sw.js`. A release that changes any file replaces that copy on the visitor's next visit, and they are shown the new files on the visit after (the worker's own text changes with every file it keeps, which is how the browser notices). A rollback to an older release does the same, in the other direction. Nothing can empty a visitor's copy at once, so a broken release is fixed by a new release; and while the host is down a visitor who holds the copy still sees the page, with its reading and question parts saying the site could not be reached.

## Changing the app after it is live

Auto-deploy is off, so a push to GitHub changes nothing on the host by itself. To publish a change: whole suite green, push to `main`, then open the service in Render's dashboard and use Manual Deploy (the latest commit, or an older one to roll back; the menu's names are as I remember them, *unverified*). A deploy replaces the one instance, so the in-memory allowances and the voice ledger's total start again, and a visitor's browser takes the new files on its next visit (see above). Whether the submission's rules let a team push fixes between the deadline and the finals has not been asked (*unverified*).

## Shutdown, 31 Dec 2026

The gateway ends at 23:59 IST on 31 Dec (the model then switches off by itself). Delete the service and the keep-awake monitor. In the speech provider's console, revoke the speech key. That console lists the stored content but has no delete option (checked 29 Nov 2026), so the owner cannot delete it there; whether the provider deletes it on request is *unverified*. Delete the host account or its secrets. In the Olostep account, delete the four change monitors (by 29 Dec; the page watch and the by-hand checks read them) and revoke the keys, the laptop's and the host's. The daily read spends credits only while the key and `OLOSTEP_DAILY_READ=1` are set, so deleting the key ends it.
