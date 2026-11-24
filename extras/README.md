# Extras

Optional features that sit beside the core app. Each one is behind its own flag, off by default, and lives only in this folder (`extras/`) and in `static/extras/`. They run on the root `requirements.txt`; nothing here adds a package.

Each extra exports a `router` (a FastAPI `APIRouter`) and a `FLAG` (the environment variable that turns it on: `1` or `true`, any case). The exported `router` has no routes: the core app calls the extra's `build(...)` with what the extra needs and mounts the result.

| Flag | Feature | State |
|---|---|---|
| `FEATURE_VOICE` | Voice input: a short recording becomes text the user can correct before it is used | Back end and browser control done and tested against a fake transcriber. The live speech-to-text call is a stub that never connects |
| `FEATURE_COUNTER_SHEET` | Counter sheet: a printable document of the claim route for one case, one sheet per account, to hand over at the bank counter | Done and tested, including in a real browser. Accepted as built at 2 to 5 A4 pages per account (see "Page count") |
| `FEATURE_WHATIF` | What-if panel: flip one answer of a case and see which routes and documents would be added or dropped | Done and tested, including in a real browser. It has no route of its own: the page asks the app's own routing for each changed case (see "What-if panel"). Not yet mounted in the main page |

Not built yet, each with its own flag: `FEATURE_GATHER`, `FEATURE_COPILOT`.

Extras import only from `contract/` (and from the shared `extras/limiter.py`). They never import the rule engine and never encode a bank or RBI rule: every statement on a page comes from the `CaseResult` they are handed.

## Try them without the main app

```
python -m extras.demo_server
```

Run it from the repository root. It serves on `127.0.0.1:8765`, prints the three demo URLs (voice, counter sheet link, what-if panel), keeps its spend ledger in a temporary folder, and uses a fake transcriber (one fixed invented sentence per language) and the three stored sample cases from `contract/fixtures.py`. The Hindi sample sentence is invented and unreviewed. Nothing leaves the machine.

## Counter sheet

`POST /api/sheet` takes a case and a language and answers with one printable HTML page: one section per account, each with the decision path (every condition, `met` or `unknown`), every branch of the plan, the document checklist, the threshold in the engine's own words, the plan and case notes, the cited clauses with their "as of" dates (the passage text is the document's own, never reworded), and the "bank's current policy governs" notice as a footer. No script runs on the page and no markup comes from the data: every string a person reads goes through `html.escape`.

### Endpoint

| Route | Request | Success reply |
|---|---|---|
| `POST /api/sheet` | Form body (`application/x-www-form-urlencoded`) with `case` (the `Case` as JSON) and `lang` (`en` or `hi`). No query string | `200` HTML, with `Content-Security-Policy: default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` and `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store` |
| `GET /api/sheet/style.css` | none | The print stylesheet. Read once when the router is made; a missing file stops start-up with `FileNotFoundError` |

### Errors

Every error is `{"error": {"code": str, "message": str}}`. Each message is fixed text and never contains a value from the request.

| Code | HTTP | Meaning |
|---|---|---|
| `bad_request` | 400 | wrong content type, a query string, a missing or repeated field, `lang` not `en` or `hi`, or a `case` that is not a valid `Case` |
| `too_large` | 413 | the body is over 32,768 bytes (it is read in pieces and stops at the cap) |
| `rate_limited` | 429 | the per-client cap was reached; `Retry-After` gives the seconds to wait |
| `no_route` | 422 | the route function has no answer for this case yet (see "How core mounts it") |
| `sheet_failed` | 500 | anything else went wrong while routing or rendering; logged by exception type name only |

### Order of checks

1. per-client rate limit (counts every request, valid or not)
2. query string, then content type
3. read the body, stopping as soon as 32,768 bytes are passed
4. strict form parse, then `Case.model_validate_json`
5. the route function; a result that is not a `CaseResult` is `sheet_failed`
6. render

### Settings (environment)

| Variable | Default | Allowed | Meaning |
|---|---|---|---|
| `FEATURE_COUNTER_SHEET` | off | `1` or `true` | Turns the feature on. Off means the routes do not exist |
| `SHEET_PER_IP_PER_MIN` | `30` | 1 to 1000 | Sheet requests per client per minute |
| `SHEET_TRUSTED_PROXY_HOPS` | `0` | 0 to 5 | How many proxies in front of the app may be believed about the client address (counted from the right of `X-Forwarded-For`). `0` ignores the header |

An unusable setting keeps the sheet off and logs the setting's name, never its value.

### How core mounts it

```python
import engine
from extras.counter_sheet import build
app.include_router(build(os.environ, engine.route, no_route=(engine.Unsupported,)))
```

`build` returns an empty router unless the flag is on, a route function is wired and the settings are usable. `no_route` names the error class (or classes) the route function raises when it has no answer; those become the fixed `422 no_route`, with no message from the engine echoed. Without it, such a case is a `500 sheet_failed`. Naming a broad class (such as `ValueError`) there would hide real engine bugs as "no route"; that is documented in the code, not enforced.

### The link

`<counter-sheet-link>` (`static/extras/counter_sheet/counter-sheet-link.js`) goes in the page slot `result-toolbar`. Properties: `case`, `result`, `lang` (`en` or `hi`). It is hidden until it has both a case and a result. It is a form that posts to `/api/sheet` and opens the sheet in a new tab (`target="_blank"`, `rel="noopener noreferrer"`), so it works from the keyboard and needs no script on the sheet. It fires no event. The host page's Content-Security-Policy must allow `form-action 'self'` for it.

### Page count

Accepted as built. Measured by the browser's own print-to-PDF on A4, on Windows 11 with Edge (Segoe UI and Nirmala UI), the same on every run:

| Sample case | Account sheets | English pages | Hindi pages |
|---|---|---|---|
| `two_banks_no_nominee` | 2 | 8 | 8 |
| `nominee_icici` | 1 | 2 | 2 |
| `icici_term_deposit_on_threshold` | 1 | 4 | 5 |

That is 2 to 5 pages per account sheet. About half of each sheet is the cited clauses' own words, printed in full so the person at the counter can point at them. Each account sheet starts on a new page (pinned by the stylesheet test and by a browser check). The page count depends on the fonts and the browser, so the browser test only guards against a sheet that has run away (at most 7 pages per account sheet); it does not promise the numbers above. The length is accepted. If it is ever cut, the options are a smaller-type clause appendix or citation pointers with no passage text.

### Languages

The page text for a Hindi sheet is the engine's `hi` text where it has one. Where it has none, the English is shown with a note that the Hindi is not available. The page's own words (headings, labels, notices) are in `extras/counter_sheet/strings.py`; the Hindi there, and in the link, is an unreviewed author draft, and every Hindi sheet says so at the top. English-only words (a bank's name, a form name) are marked `lang="en"` on a Hindi page.

### Evidence

| Concern | Where it is tested |
|---|---|
| Every string is escaped and no markup comes from data | `test_render.py` (markup-looking text in every field and every note kind) |
| Every route and every note kind has a title or renders | `test_render.py` (parametrised over the contract's `Route` and `NoteKind` values) |
| Plans with no branches, no threshold, a claim-on-hold note | `test_render.py` |
| A note that cites two different sources: both clauses are marked and listed; a Hindi sheet with no Hindi text for it says so | `test_render.py` |
| Strict input; errors are generic and carry no request value | `test_routes.py` |
| The body is capped while it is read, not after | `test_routes.py` |
| Rate limit per client; a forged forwarding header buys nothing without a trusted proxy | `test_routes.py`, `test_limiter.py` |
| The engine's "no route" error becomes a fixed 422; any other error a fixed 500 | `test_routes.py` (the `no_route` tests) |
| Settings are validated; a bad one keeps the sheet off and its value is not logged | `test_config.py`, `test_init.py` |
| The print stylesheet (page size, page break between accounts, no split blocks) | `test_css.py` |
| The link and the demo files: no storage, no third-party address, fixed form attributes | `test_static.py` |
| The link, the sheet and the print, in a real browser: opened from the keyboard in a new tab, no script, no request to any other address, A4 page counts, one account per page | `test_browser.py` (runs `browser_tests/browser.test.mjs`) |

Beyond those tests, the renderer was run on results from the real rule engine (merged at `954c0e7`): 3,185 routed results, each rendered in English and Hindi, checked for balanced HTML, one sheet and one policy notice per plan, no empty lists and no leaked Python text. That check looks at structure only; it is a scratch script and is not committed, and most of the random case space is still refused by the engine (it raises for wills on non-nominee accounts, joint holders and some claimant combinations).

Mutation checks (a scratch script that changes one line of the code and expects a test to fail), kept outside the repository. Counts are from the runs described; "equivalent" means the change cannot alter what a reader sees:

| Target | Result |
|---|---|
| Renderer, first pass | 17 of 17 caught |
| Renderer, second pass | 47 of 47 caught after tests were strengthened |
| Renderer, third pass | 53 of 71 on the first run; 66 of 71 after 13 new tests; the 5 left are equivalent (labels the page never shows twice, a title that holds no markup characters) on the checked precondition that the 71 fixed strings hold no `<`, `>`, `&` or `"` |
| Stylesheet | 14 of 14 caught |
| `no_route` seam | 15 of 15 caught |
| Demo server | 34 of 35, plus 1 equivalent (the case is dumped in a mode that only differs for non-JSON values; every `Case` field is JSON-native) and 10 of 10 on a follow-up |
| Link and demo page | 52 of 52 caught |
| Browser test | 7 of 10 caught; the other 3 are covered elsewhere (`rel` by `test_static.py`, the form's `lang` by the link tests, the page break by `test_css.py` and the browser's one-account-per-page check) |

Honest framing: the escaping, vocabulary, `lang` and structure tests were written after the code and proven able to fail by those mutations, not by a red phase. The stylesheet was written before its test. The browser test passed on its first run and was proven able to fail the same way.

### Known limits

- The sheet is 2 to 5 A4 pages per account sheet; the length is accepted (see "Page count" above).
- The print look was not inspected by eye: no PDF viewer was available. What is checked is that the stylesheet applies, the fonts are embedded (Nirmala UI for Devanagari on this machine) and the page counts above. Layout at other fonts or browsers is untested.
- There is no print button: the person uses the browser's own print.
- `GET /api/sheet/style.css` has no per-client limit.
- If the engine errors for a reason other than "no route", the sheet route answers `500 sheet_failed`; the error opens in the new tab as JSON, not as a styled page.
- The Hindi chrome strings and the link's Hindi are unreviewed drafts.
- The real-engine check covers only the cases the engine currently answers.

### Files

| File | Job |
|---|---|
| `counter_sheet/render.py` | `render_sheet(result, lang)`: the page, from a `CaseResult` |
| `counter_sheet/strings.py` | The page's own words in English and Hindi, and the title of every route |
| `counter_sheet/routes.py` | The two endpoints, the order of checks, the error table |
| `counter_sheet/config.py` | Reads and validates the settings |
| `counter_sheet/__init__.py` | `build(environ, route_fn, no_route)` and the exported (empty) `router` |
| `static/extras/counter_sheet/sheet.css` | Print stylesheet (A4, 15 mm margins, one account per page, no split blocks) |
| `static/extras/counter_sheet/counter-sheet-link.js`, `.css` | The `<counter-sheet-link>` element |
| `static/extras/counter_sheet/demo.html`, `.js`, `.css` | The standalone demo page |

## What-if panel

`<what-if-panel>` (`static/extras/whatif/what-if-panel.js`, with `what-if-panel.css`) goes in the page slot `case-controls`. It shows the answers of the case on the page as drop-downs: the claimant, the will, whether it was probated, a dispute, a restraining order, and for each account the holders, survivorship, whether the other holder is alive and the nominee. Flipping one answer asks the page to route the changed case. When the answer arrives, the panel lists, per account, which routes and which documents the change adds or drops against the answers the person started with. An account that the changed answers add or remove is listed as added or dropped as a whole. "Back" returns to the person's own answers.

The panel makes no request and calls no model. The page does the routing (`POST /api/route`, which needs no model), so a what-if costs nothing.

### How a page uses it

| What | How |
|---|---|
| Give it a case | Set `panel.case` and `panel.result` (the `Case` and the `CaseResult` for it). They are paired one tick later, so either order works |
| It asks | A bubbling, composed `case-change` event with a copy of the changed case in `event.detail.case`. The page routes it and sets `panel.case` and `panel.result` again |
| The rules do not cover the changed case | The page calls `panel.noRoute(case)`; the panel says so and puts the answers back |
| Language | The `lang` attribute: `hi` is Hindi, anything else is English |
| How long it waits | The `timeout-ms` attribute (default 8000, at most 60000). After that it says so, puts the answers back and ignores a late answer |
| Whether a what-if is on | The `data-whatif` attribute is on the element while the result on show answers other answers than the person's own |

A case and result the panel did not ask for (the page starting over, or another sample case) become its new starting answers. Setting something that is not a case and a result hides the panel.

A page must load `/static/extras/whatif/what-if-panel.js` and `what-if-panel.css`; the script imports `controller.js`, `diff.js` and `strings.js` from the same folder. Its content security policy needs `script-src 'self'` and `style-src 'self'` and nothing else for the panel. There is no route to mount: `extras.whatif.FLAG` names the flag and `extras.whatif.router` is empty.

### Evidence

| Concern | Where it is tested |
|---|---|
| The state machine: flipping, pairing a case with its answer, late and unrequested answers, Back, "no route", timeouts, input that is not a case or result, frozen inputs | `whatif/web_tests/controller.test.mjs` (50 tests) |
| The comparison of two results: added, removed and kept accounts, routes and documents, bad input, inputs left as they were | `whatif/web_tests/diff.test.mjs` (15 tests) |
| Every word in English and Hindi, and every table pinned to the contract's own lists | `whatif/web_tests/strings.test.mjs` (21 tests) |
| The 86 Node tests run under pytest | `whatif/test_web.py` |
| The shipped files: the exact set of files, names the demo server will serve, no call that writes markup, no storage or network call, only the three imports, one panel and a `lang` on the demo page, colours only from the palette with contrast pairs (4.5 to 1 for text, 3 to 1 for the focus ring), the focus ring never removed, `hidden` always wins | `whatif/test_static.py` (32 tests) |
| In a real browser: the demo page opens with no what-if on; one flip sends one `case-change` and waits; a change that adds and drops, and one that only drops; Back; "no route"; timeout; Hindi and back to English; markup shown as text; a stand-in page answering from stored samples; a keyboard-only path with focus kept; measured contrast; no storage or cookie; no request but the panel's own files | `whatif/test_browser.py` (runs `whatif/browser_tests/browser.test.mjs`, 12 tests) |
| The demo server's routes for the sample cases and the page | `test_demo_server.py` |

Mutation checks (a scratch script that changes one line of the code and expects a test to fail), kept outside the repository. "Caught" means the test run failed:

| Target | Result |
|---|---|
| `controller.js` | 80 of 80 caught by the Node tests |
| `diff.js` | 26 of 26 caught |
| `strings.js` | 41 of 41 caught |
| The shipped files, 13 changes (storage or markup added, an `@import`, an inline script, text too pale, the focus ring removed, an import of a file that is not shipped, colours written out again, two panels, no `lang`, `hidden` no longer winning, one rule in `diff.js` broken) | 13 of 13 caught by `test_static.py` and the Node tests |
| `what-if-panel.js` | No mutation sweep of its own. Its tests are the 12 browser tests and the static checks |

Each change was checked to apply once and to leave a file that still parses. The mutation checks were run after the tests existed; they are the evidence that the tests can fail, not a red phase.

### Known limits

- It is not on the main page yet. A page has to place it in `case-controls` and answer `case-change`.
- It has only been run with the demo page's stand-in, which answers a changed case from three stored sample cases and encodes no rules. It has not been run against `POST /api/route` in a real page.
- The Hindi is an unreviewed author draft (`static/extras/whatif/strings.js`), and unlike the counter sheet the panel does not say so on screen.
- Browser tests ran in Edge, headless, on one machine. The layout at narrow widths and in other browsers is untested.
- The browser-test starter `voice/browser_tests/cdp.mjs` is shared. One run had all 12 what-if browser tests fail when it could not read the browser's port file (`EBUSY`). It now keeps polling when that read fails with a transient error. The failure was not reproduced on demand, so the change is not proven against it.

### Files

| File | Job |
|---|---|
| `whatif/__init__.py` | `FLAG` and the exported (empty) `router` |
| `static/extras/whatif/what-if-panel.js`, `.css` | The `<what-if-panel>` element |
| `static/extras/whatif/controller.js` | The state, as a pure reducer |
| `static/extras/whatif/diff.js` | Compares two results |
| `static/extras/whatif/strings.js` | The panel's words in English and Hindi |
| `static/extras/whatif/demo.html`, `.js`, `.css` | The standalone demo page and its stand-in for the case page |
| `whatif/web_tests/`, `whatif/browser_tests/` | The Node tests and the real-browser test |
| `whatif/test_web.py`, `test_static.py`, `test_browser.py` | pytest: runs the Node tests, checks the shipped files, runs the browser test |

## Voice input control

`<voice-input>` (`static/extras/voice/voice-input.js`, with `voice-input.css`) goes in the page slot `intake-input`. The user agrees to a notice, records up to 60 seconds, reviews and corrects the transcript, and presses "Use this text"; the element then fires a bubbling, composed `voice-transcript` event with `{text}`, and the host page decides what to do with it. `static/extras/voice/demo.html` runs it on its own.

- **Consent first.** The recorder stays off until the user presses "I understand, continue". The draft notice reads: "Your recording is sent to a third-party speech-to-text service to turn it into text. Do not say names, account numbers, Aadhaar, PAN or phone numbers." The notice is a draft that must match the privacy page.
- **Recording.** A visible timer and a hard stop at 60 seconds. The page decodes and resamples the recording to a 16 kHz mono 16-bit WAV (`wav.js`) and sends it to `POST /api/voice/transcribe` with the consent header. The server stays the trust boundary: the browser's checks are for the user's benefit only.
- **No storage.** No `localStorage`, `sessionStorage`, cookies or IndexedDB (checked in a real browser). No third-party script, font or address (checked in a real browser: the page asks only for its own files and the voice route).
- **Text, not markup.** Every node is built with `createElement` and `textContent`. The server's error text is never shown: each server error code maps to fixed text in `messages.js`.
- **Accessibility.** Keyboard operable, every control labelled, an `aria-live` status, a `lang` attribute on Hindi text, visible focus, and contrast probed in the browser for the states the tests reach.
- **Language.** All voice strings are English only on purpose: Hindi strings need the owner's review first.
- **Typing always works.** If voice is off, unsupported, denied the microphone or fails, the control says so in plain text and nothing else on the page depends on it.

### Voice evidence

| Concern | Where it is tested |
|---|---|
| The control's state machine, the WAV encoder, the recorder, the upload, the messages | 104 Node unit tests in `extras/voice/web_tests/` (run from `test_web.py`) |
| Static checks: no storage calls, no third-party address, no `innerHTML`, files shipped | `test_static.py` |
| The control in a real browser: keyboard path, consent gate, fake microphone, held and answered requests, error mapping, accessibility tree, focus, contrast, no storage, only own requests | 22 browser tests in `extras/voice/browser_tests/browser.test.mjs` (run from `test_browser.py`) |
| The 60-second hard cap against a real clock | One browser test that takes 65 seconds; runs only with `VOICE_BROWSER_SLOW=1` (it passed when run) |

Mutation checks (outside the repository): UI sweep 157 of 162 caught (two survivors cosmetic, two equivalent, and the order of the status line and the notice is not pinned); stylesheet batch 27 caught and 21 survived; wiring batch 22 caught and 2 survived; class-name batch 4 caught and 7 survived; the three slow-cap mutants all caught. The survivors are mostly cosmetic styling the tests do not look at; they are listed here, not hidden.

### Voice known limits

- If the recorder never fires its stop event, the control waits (a hang the tests do not close).
- The browser skips a `textContent` write when the element already holds one identical text child; a status that repeats the same text is not re-announced.
- Layout at 320 px width, target size and reflow are untested. Disabled and error styling is cosmetic and its contrast is not probed, nor is the contrast of borders (non-text contrast).
- A real microphone has not been tried by the tests (they use the browser's fake device). Before relying on it, on a real device: grant the permission, record 10 seconds of Hindi, record 10 seconds of English, deny the permission and check the message, record past 60 seconds and check it stops, and use "Discard".
- The element asks `GET /api/voice/status` itself when it starts. Only a clear `{"enabled": true}` lets it go on; a `404` (the routes do not exist while `FEATURE_VOICE` is off), any other answer and a failed request all show "voice is off" with no controls, and the microphone is never touched.

## Voice input back end

A browser sends one short WAV recording; the server returns a transcript as plain text. The audio is processed in memory and never written, logged or returned.

### Endpoints

| Route | Request | Success reply |
|---|---|---|
| `POST /api/voice/transcribe` | Raw WAV bytes in the body. `Content-Type: audio/wav`. Header `X-Consent: 1`. Query: none (Hindi) or exactly one `lang=hi` or `lang=en` | `200 {"transcript": str, "seconds": float, "lang": "hi" or "en"}` |
| `GET /api/voice/status` | none | `200 {"enabled": bool}`. Says nothing else, in particular nothing about the ledger |

The audio must be mono, 16-bit PCM, 16 kHz or 24 kHz, in the plain 44-byte-header layout, at most 60 seconds and 3,000,000 bytes. The server reads the bytes; it does not trust the file name or the media type for anything but the first check.

### Errors

Every error is `{"error": {"code": str, "message": str}}` with `Cache-Control: no-store`. Each message is fixed text; it never contains a value from the request.

| Code | HTTP | Meaning |
|---|---|---|
| `bad_request` | 400 | `lang` or another query parameter is not allowed |
| `consent_required` | 403 | `X-Consent: 1` is missing |
| `bad_audio` | 400 | wrong media type, or the bytes are not a usable WAV (one generic message for every cause) |
| `too_long` | 413 | longer than 60 seconds |
| `too_large` | 413 | more than 3,000,000 bytes |
| `rate_limited` | 429 | a per-minute cap was reached; `Retry-After` gives the seconds to wait |
| `voice_off` | 503 | the spend ledger refused the call, is unreadable, or voice was switched off |
| `upstream_error` | 502 | the speech service timed out, failed, or returned something that is not usable text |

### Order of checks

The first check that fails answers. Nothing is read from the body, booked or transcribed before the checks above it pass.

1. per-client rate limit (counts every request, valid or not)
2. consent header
3. query string
4. media type (`audio/wav`; case, spaces and parameters such as `; codecs=1` are ignored)
5. read the body, stopping as soon as 3,000,000 bytes are passed
6. WAV check, then the 60-second check
7. shared rate limit (only requests that passed 1 to 6 count against it)
8. book the worst-case cost in the ledger
9. call the transcriber, with a timeout
10. check the transcript (must be text, at most 5,000 characters), turn control characters into spaces, collapse whitespace

### Settings (environment)

| Variable | Default | Allowed | Meaning |
|---|---|---|---|
| `FEATURE_VOICE` | off | `1` or `true` | Turns the feature on. Off means the routes do not exist |
| `VOICE_LEDGER_PATH` | none | absolute path, parent directory must exist | Where the ledger file lives. Required: without it voice stays off |
| `VOICE_LIMIT_USD` | `10` | above 0, at most 100, up to 6 decimals | Spend limit for the ledger |
| `VOICE_PER_IP_PER_MIN` | `5` | 1 to 1000 | Transcribe requests per client per minute |
| `VOICE_GLOBAL_PER_MIN` | `30` | 1 to 1000 | Validated transcribe requests per minute, all clients together |
| `VOICE_STATUS_PER_MIN` | `60` | 1 to 1000 | Status requests per client per minute |
| `VOICE_TIMEOUT_S` | `30` | 1 to 120 | Seconds to wait for the speech service |
| `VOICE_TRUSTED_PROXY_HOPS` | `0` | 0 to 5 | How many proxies in front of the app may be believed about the client address (counted from the right of `X-Forwarded-For`). `0` ignores the header |

An unusable setting keeps voice off and logs the setting's name, never its value.

### Spend ledger

- Money is counted in whole micro-dollars. The price is 50 micro-dollars per second of audio ($0.18 per hour). That price is **unverified**: it was not read from the provider's current price list and must be checked before a live call.
- Before each call the ledger books the worst case: the price times the longer of the clip length (rounded up) and 10 seconds. A booking is never refunded, whatever the call does.
- A call that would pass the limit is refused (`voice_off`) and nothing is sent. A missing, unreadable or unwritable ledger file also refuses: the check fails closed.
- If the speech service reports that its budget is used up (the transcriber raises `BudgetExhausted`), voice is switched off for good, in memory and in the file.
- A lock makes concurrent requests book one after another, so they cannot jointly pass the limit.
- The file holds only `{"v": 1, "spent_micro": int, "off": bool}`. It is written to a temporary file and swapped in.

### What is kept

- Audio: in memory for the length of one request. Not written to disk (tested), not logged, not in any reply.
- Transcript: returned to the caller and nothing else. Not logged, not stored.
- Logs: reasons and exception type names only. A test sends marker text through 14 failure and success paths and checks it never appears in a log record.
- Client addresses: held in memory by the rate limiter (up to 10,000 at a time), never written or logged, gone when the process stops.
- Disk: the ledger file (a number and an on/off flag).

### Evidence

| Concern | Where it is tested |
|---|---|
| Audio and transcript text never reach the logs | `test_routes.py`: `test_neither_audio_nor_transcript_text_reaches_the_logs` (14 scenarios), `test_an_upstream_failure_is_logged_by_exception_type_only` |
| Audio is never written to disk | `test_routes.py`: `test_audio_is_never_written_to_disk` |
| Errors are generic and carry no request value | `test_routes.py`: `test_the_error_table_matches_the_contract`, `test_any_other_upstream_error_is_generic_and_the_booking_stands` |
| Input is validated strictly | `test_audio.py` (the bytes), `test_routes.py` (consent, query, media type, size, length, order), `test_config.py` (settings) |
| The upload is capped while it is read, not after | `test_routes.py`: `test_the_route_stops_reading_the_upload_once_the_cap_is_passed`, `test_the_upload_is_not_read_at_all_until_the_headers_are_accepted` |
| Rate limits per client and overall; a forged forwarding header buys nothing without a trusted proxy | `test_limiter.py`, and the rate-limit tests in `test_routes.py` |
| The spend limit holds and fails closed | `test_ledger.py`, and the ledger tests in `test_routes.py` |
| A slow or failing speech service cannot hang the answer or leak detail | `test_routes.py`: `test_a_slow_call_times_out_and_the_booking_stands` and the upstream tests |
| Unusable speech-service output is refused | `test_routes.py`: tests on non-text results, the 5,000-character limit and `clean` |
| No test can reach the network | `conftest.py` makes any connection to a non-local address fail the test |

### Known limits

- The ledger counts only calls this app made. It cannot see the speech service's own balance, so it bounds this app's use and does not guarantee that nothing is charged.
- The ledger resets if its file is deleted, and on a host whose disk is wiped on each deploy. Point `VOICE_LEDGER_PATH` at storage that lasts.
- One worker only. The ledger lock and the rate limiters are per process; with several workers each would have its own count.
- A per-client cap can be dodged by a client with many addresses. The shared cap and the ledger still bound the total.
- With `VOICE_TRUSTED_PROXY_HOPS=0` everyone behind one proxy shares a single bucket. With the wrong hop count an unusable header falls back to the address the proxy connects from.
- There is no timeout in the app for a client that sends its body very slowly. The host's proxy should enforce one.
- A speech call that hangs is answered after `VOICE_TIMEOUT_S`, but its worker thread runs until the call itself ends. How many can pile up is bounded only by the rate limits and the timeout.
- A leaked key for the speech service would bypass the ledger. The key must live only in the host's secret store, never in the repo, a log, a page or a message.
- Once the live call is wired, the audio goes to a third-party speech-to-text API. The privacy page must say so, and what that API keeps and for how long is unverified.
- The page that mounts this router must keep debug mode off and the automatic API docs page off in production.
- Hinglish (Hindi written in Latin letters) is untested for speech input. Hindi and English are the two languages the route accepts.

### Live speech-to-text

`LiveTranscriber` in `voice/transcribe.py` is a stub that raises and never connects, and the exported `extras.voice.router` has no routes until a real transcriber is passed to `build`. This is on purpose: a router wired to a stub would book budget for a call that cannot happen. The request shape in the stub's docstring is **unverified**. Wiring the real call needs the provider's current docs and a separate API key, and the first live call needs the owner's go-ahead.

```python
from extras.voice import build
router = build(os.environ, SomeTranscriber())   # empty router unless the flag, the settings and a transcriber are all present
```

### Files

| File | Job |
|---|---|
| `voice/audio.py` | WAV check from the bytes: format, length, size |
| `voice/config.py` | Reads and validates the settings |
| `voice/ledger.py` | Spend ledger |
| `limiter.py` (in `extras/`, shared with the sheet) | Per-minute caps and the client address |
| `voice/transcribe.py` | The transcriber interface, a fake for tests and the demo, the live stub |
| `voice/routes.py` | The two endpoints and the order of checks |
| `voice/__init__.py` | `build(environ, transcriber)` and the exported `router` |
| `static/extras/voice/` | The `<voice-input>` element: `voice-input.js` and `.css`, `controller.js` (state machine), `recorder.js`, `wav.js`, `upload.js`, `messages.js`, and `demo.html`, `.js`, `.css` |
| `demo_server.py` | Local demo server for the voice control, the counter sheet and the what-if panel (see "Try them without the main app") |

## Dependencies

No package is added by the extras. They use the pins in the root `requirements.txt` and `requirements-dev.txt`.

| Package | Pin | Licence | Used for |
|---|---|---|---|
| FastAPI | 0.165.0 | MIT | The routes |
| Starlette | 1.10.0 | BSD-3-Clause | Request handling under FastAPI |
| Uvicorn | 0.54.0 | BSD-3-Clause | The demo server, and the real server the browser tests start on a local port |
| httpx | 0.28.1 | BSD-3-Clause | The test client, and the streaming-upload tests only |
| pytest | 9.2.0 | MIT | Tests |

Licences are read from the installed package metadata.

Two tools are needed at test time only and are not packages of the project: Node (its built-in test runner, `fetch` and `WebSocket`; no npm package is used) and a Chrome-family browser (Edge or Chrome, run headless and driven over the DevTools protocol on a throwaway profile). Neither ships with the app. The extras ship plain HTML, ES modules and CSS with no build step, no CDN script, no web font and no analytics.

Running the tests prints one deprecation warning from the test client of the pinned Starlette and httpx versions. It is not silenced.

## Running the tests

From the repository root, with the root requirements installed:

```
python -m pytest extras -q -rs
```

`-rs` lists any skipped test with its reason. On the last full run (commit `2bc0a37` plus the what-if files) the extras suite was 818 passed with nothing skipped, in about 32 seconds, and `pytest contract engine` was 282 passed. The Node unit tests can also be run directly: `node --test extras/voice/web_tests/` was 104 passed and `node --test extras/whatif/web_tests/` was 86 passed (pytest runs both as well). The what-if files alone: `python -m pytest extras/whatif -q -rs` was 34 passed.

| Variable | Effect |
|---|---|
| `VOICE_BROWSER` | Path of the Chrome-family browser all three browser tests (voice, counter sheet, what-if) should use. Without it, Edge or Chrome is looked for in the usual places. If Node or a browser is not found, the browser tests skip and `-rs` says why. Run them one at a time: each starts a browser and a local server |
| `VOICE_BROWSER_SLOW` | `1` runs the voice control's 65-second hard-cap test, which is skipped otherwise |
| `SHEET_PDF_DIR` | A folder in which the sheet's browser test keeps the PDFs it prints, for a look |

`python -m pytest extras/counter_sheet/test_browser.py -rP` shows the measured page counts. No test makes a network call outside the local machine (a fixture in `extras/conftest.py` fails any other connection), reads a credential file or needs one.
