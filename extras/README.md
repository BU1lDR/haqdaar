# Extras

Optional features that sit beside the core app. Each one is behind its own flag, off by default, and lives only in this folder (`extras/`) and in `static/extras/`. They run on the root `requirements.txt`; nothing here adds a package.

Each extra exports a `router` (a FastAPI `APIRouter`) and a `FLAG` (the environment variable that turns it on: `1` or `true`, any case). The exported `router` has no routes: the core app calls the extra's `build(...)` with what the extra needs and mounts the result.

| Flag | Feature | State |
|---|---|---|
| `FEATURE_VOICE` | Voice input: a short recording becomes text the user can correct before it is used | Back end and browser control done and tested against a fake transcriber. The live speech-to-text client is tested against a stand-in server on this machine and has made two real calls, a silent one-second clip (HTTP 200, an empty transcript) and, on 1 Dec 2026, one English sentence read aloud by the author (HTTP 200, the words came back as read); nothing live is switched on without the owner's key and go-ahead (see "Live speech-to-text") |
| `FEATURE_COUNTER_SHEET` | Counter sheet: a printable document of the claim route for one case, one sheet per account, to hand over at the bank counter | Done and tested, including in a real browser. Page one of each account stands alone (the route, the papers to bring with a box to tick for each, the form numbers); the reasons and the quoted clauses follow on a page of their own, 2 to 5 A4 pages per account in all (see "Page count"). When core passes it the daily read of the source files, each clause also says the day its file was last checked (see "Checked lines") |
| `FEATURE_WHATIF` | What-if panel: flip one answer of a case and see which routes and documents would be added or dropped | Done and tested, including in a real browser. It has no route of its own: the page asks the app's own routing for each changed case (see "What-if panel"). Not yet mounted in the main page |
| `FEATURE_GATHER` | Gathering list: every document the whole plan asks for, listed once, with the name and form each bank uses for it | Done and tested, including in a real browser. It has no route of its own: it reads the result the page already has (see "Gathering list"). Not yet mounted in the main page |

One more, with its own flag: `FEATURE_COPILOT`, the case copilot. Its back end and page element are done and tested against a scripted stand-in model (see "Case copilot"), and the host's adapter has been run against a real model.

Extras import only from `contract/` (and from the shared `extras/limiter.py` and `extras/stamps.py`). They never import the rule engine and never encode a bank or RBI rule: every statement on a page comes from the `CaseResult` they are handed.

## Try them without the main app

```
python -m extras.demo_server
```

Run it from the repository root. It serves on `127.0.0.1:8765`, prints the four demo URLs (voice, counter sheet link, what-if panel, gathering list), keeps its spend ledger in a temporary folder, and uses a fake transcriber (one fixed invented sentence per language) and the three stored sample cases from `contract/fixtures.py`. The Hindi sample sentence is invented and unreviewed. Nothing leaves the machine.

## Counter sheet

`POST /api/sheet` takes a case and a language and answers with one printable HTML page: one section per account. Page one of an account is what the family takes to the counter: the threshold in the engine's own words, the account's own notes (a claim on hold, no route found, how the limit was compared), every branch of the plan with its document checklist (a box to tick for each paper, the form numbers, the "any one of these" lines and the options), and, as a footer, the date the source documents were retrieved and the "bank's current policy governs" notice. The details follow on a page of their own, and only when an account has any: for each branch, the sources it is based on, the decision path (every condition, `met` or `unknown`) and its notes, then the notes for the whole claim and the cited clauses with their "as of" dates (the passage text is the document's own, never reworded). The source numbers beside the papers on page one are the numbers of those clauses. No script runs on the page and no markup comes from the data: every string a person reads goes through `html.escape`.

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

`build` also takes `status`, a function with no arguments that returns what `GET /api/checks` answers (or None). Core passes `checks.status` from `app/readcheck.py`; see "Checked lines".

### The link

`<counter-sheet-link>` (`static/extras/counter_sheet/counter-sheet-link.js`) goes in the page slot `result-toolbar`. Properties: `case`, `result`, `lang` (`en` or `hi`). It is hidden until it has both a case and a result. It is a form that posts to `/api/sheet` and opens the sheet in a new tab (`target="_blank"`, `rel="noopener noreferrer"`), so it works from the keyboard and needs no script on the sheet. It fires no event. The host page's Content-Security-Policy must allow `form-action 'self'` for it.

### Checked lines

Under each clause it quotes, the sheet can print one line: the day that clause's file was last checked, in the words the page uses for the same stamp. `extras/stamps.py` holds the four lines in English and Hindi and the choice among them; it is the twin of `stampFor` in `static/sources.js`, and a node test runs both over the same 40 odd asks and fails if they differ. The four lines: read again and found; read again and not found ("It may have changed. Ask the branch what applies now."); checked by hand against a saved copy; checked by hand against a page's date and version. A clause with no check on record, or whose passage the reader could not judge, gets no line. The line is the last thing in its clause, in black and white, and the not-found line is bold in a dashed box so it shows on a photocopy. A Hindi sheet gets the Hindi of the page's lines (reviewed by the project owner on 3 December 2026, not an independent review).

The lines come from `status()`, the daily read's answer, that core passes to `build(..., status=...)`. The route asks it once for each sheet it makes, after the request has passed every check, so a request turned away never asks. It answers from memory and calls nothing outside; nothing about the case goes to it. If it raises, the sheet is made without lines and the exception's type name is logged. A sheet made with no status is byte for byte the sheet it was.

### Page count

Accepted as built. Measured by the browser's own print-to-PDF on A4, on Windows 11 with Edge (Segoe UI and Nirmala UI), the same on every run. Page one of an account stands alone and its details start a page of their own, so a person who wants only the papers to bring prints only page one (the browser's print dialog lets them choose the pages; the sheet has no button for it):

| Sample case | Account sheets | English pages | Hindi pages | Page one of every account together, in both languages |
|---|---|---|---|---|
| `two_banks_no_nominee` | 2 | 7 | 6 | 2 |
| `nominee_icici` | 1 | 3 | 2 | 1 |
| `icici_term_deposit_on_threshold` | 1 | 5 | 5 | 2 |

Page one is one page for each account, except for `icici_term_deposit_on_threshold`, the densest sample (two routes of 7 and 4 papers and two long notes, exactly at the bank's limit), where it is two.

With its details that is 2 to 5 pages per account sheet. With every clause carrying the longest checked line (the not-found line, the only one that is bold and boxed) the counts are 8 and 8, 3 and 3, 5 and 5: the checked lines sit under the clauses, on the details pages, so page one does not change. The details pages are the cited clauses' own words, printed in full so the person at the counter can point at them, with the reasons each route applies. Each account sheet starts on a new page, and so do its details (pinned by the stylesheet test and by a browser check). The page count depends on the fonts and the browser, so the browser test only guards against a sheet that has run away (at most 8 pages per account sheet, and at most 2 for page one of an account); it does not promise the numbers above. It runs twice: on plain sheets and on sheets with every clause carrying the longest checked line. The length of the details is accepted. If it is ever cut, the options are a smaller-type clause appendix or citation pointers with no passage text.

### Languages

The page text for a Hindi sheet is the engine's `hi` text where it has one. Where it has none, the English is shown with a note that the Hindi is not available. The page's own words (headings, labels, notices) are in `extras/counter_sheet/strings.py`. The project owner, a first-language Hindi speaker, reviewed the Hindi there and in the link on 25 November 2026; that is not an independent review. The engine's Hindi text, which the sheet also shows, was reviewed by the project owner on 28 November 2026 (not an independent review). The owner has since also read the sheet's Hindi page, again with no second reader, and a Hindi sheet carries no draft notice. English-only words (a bank's name, a form name) are marked `lang="en"` on a Hindi page.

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
| The link, the sheet and the print, in a real browser: opened from the keyboard in a new tab, no script, no request to any other address, A4 page counts, one account per page | `test_browser.py` (runs `counter_sheet/browser_tests/browser.test.mjs`; once on plain sheets and once with every clause carrying the longest checked line) |
| The checked lines: the sheet gains only those lines, at most one per clause, last in the clause, escaped like every other string, in the right language, no third-party name; a sheet made with no status is unchanged | `test_checked.py` |
| The choice of line (found, not found, by hand, none) for odd inputs, and that it equals the page's own over 40 asks | `extras/test_stamps.py` (with a node parity test) |
| The daily read is asked at each sheet and not for a request turned away; a failing read gives the plain sheet and logs the type only; the real app passes its read through | `test_routes.py`, `test_init.py`, `app/test_mount.py`, `extras/test_demo_server.py` |
| The lines are black and white, the not-found line is bold and boxed, no line starts a page | `test_css.py` |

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
| Checked lines (the choice of line, the page, the route, `build`, the mount, the demo server and the stylesheet) | 24 of 24 caught. Two more changes to the day check (`re.match` for `re.fullmatch`, `\d` for `[0-9]`) are equivalent: the calendar check after it refuses the same days |

Honest framing: the escaping, vocabulary, `lang` and structure tests were written after the code and proven able to fail by those mutations, not by a red phase. The stylesheet was written before its test. The browser test passed on its first run and was proven able to fail the same way.

### Known limits

- Page one of an account is one A4 page, or two for the densest sample; with its details an account sheet is 2 to 5 pages, and the length is accepted (see "Page count" above). Page one fits only on this machine's fonts: the Hindi pages of the two-account sample come close to the foot of the page, so a wider font may push the footer onto a second page.
- Page one of every sample sheet, in English and Hindi, and part of the details of two of them were looked at in images rendered from the browser's PDF, not on paper and not in a PDF viewer. Otherwise what is checked is that the stylesheet applies, the fonts are embedded (Nirmala UI for Devanagari on this machine) and the page counts above. Layout at other fonts or browsers is untested.
- The checked lines print only for a file with a check on record: the by-hand days for the ICICI files and the RBI page always, the SBI and HDFC days only while the app's daily read runs (off unless the host sets `OLOSTEP_DAILY_READ=1` and a key). A reading older than three days is dropped, so a sheet made after that has no line for that file. A line shows the day only, as `yyyy-mm-dd`. They were looked at in a screen capture in English and Hindi, not on paper.
- There is no print button: the person uses the browser's own print.
- `GET /api/sheet/style.css` has no per-client limit.
- If the engine errors for a reason other than "no route", the sheet route answers `500 sheet_failed`; the error opens in the new tab as JSON, not as a styled page.
- The Hindi of the sheet's own words and of the link was reviewed by the project owner on 25 November 2026 (not an independent review). The engine's Hindi text on the sheet was reviewed on 28 November 2026 (not an independent review). The same review changed the sheet's closing sentence to end "बैंक की मौजूदा नीति ही मान्य है", as the gathering list's does, and wrote the RBI line with "RBI" in Latin letters. The owner has since also read the sheet's Hindi page, again with no second reader, and the draft notice the Hindi sheet used to carry has been taken off.
- The real-engine check covers only the cases the engine currently answers.

### Files

| File | Job |
|---|---|
| `counter_sheet/render.py` | `render_sheet(result, lang, checks=None)`: the page, from a `CaseResult` (and the daily read's status, for the checked lines) |
| `counter_sheet/strings.py` | The page's own words in English and Hindi, and the title of every route |
| `counter_sheet/routes.py` | The two endpoints, the order of checks, the error table |
| `counter_sheet/config.py` | Reads and validates the settings |
| `counter_sheet/__init__.py` | `build(environ, route_fn, no_route, status)` and the exported (empty) `router` |
| `stamps.py` (in `extras/`, shared) | The four checked lines in English and Hindi and the choice among them: the twin of `stampFor` in `static/sources.js` |
| `static/extras/counter_sheet/sheet.css` | Print stylesheet (A4, 10 mm top and bottom and 12 mm side margins, one account per page with its details on a page of their own, no split blocks) |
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
| Every word in English and Hindi, and every table pinned to the contract's own lists | `whatif/web_tests/strings.test.mjs` (23 tests) |
| The 88 Node tests run under pytest | `whatif/test_web.py` |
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
- The Hindi (`static/extras/whatif/strings.js`) was reviewed by the project owner, a first-language Hindi speaker, on 25 November 2026; that is not an independent review. The review covers everything the panel shows, so the panel carries no draft notice on screen. The three document names the review rewrote (the surety bond, the disclaimer and the independent declaration) carry the reviewed wording, and `strings.test.mjs` pins them to `contract/doc_info.json`.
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

## Gathering list

`<gather-list>` (`static/extras/gather/gather-list.js`, with `gather-list.css`) goes in the page slot `result-toolbar`, beside the counter-sheet link. It reads the `CaseResult` the page already has and lists every document the whole plan asks for, each document once, under the contract's own plain name for it ("Claim form", "Death certificate" and so on). Under each document it shows, for every account that lists it, the name and form that bank uses for it, and how much the plan needs it:

| Words on the page | What the result says |
|---|---|
| Required on every route | a required item that is a single document, outside any package, on every route of that account |
| Required on some routes only | the same, on some routes of that account but not all |
| Part of a choice; see your plan | required, but as one of several documents (any one will do) or inside a package of alternatives |
| If it applies to you | the checklist item's need is `if_applicable` |
| The bank may ask for this | the checklist item's need is `bank_may_ask` |

One document can carry more than one of these at one account (a plain requirement on one route and part of a package on another), and the same document can be required at one bank and a choice at another. With several accounts the documents go under two headings: "Listed for every account" (the document key is listed at every account) and "Listed for only some accounts". With one account there are no headings and no account names. An account that lists no document is named with a note: "No documents are listed for this account. That does not mean none are needed; confirm with the branch." A result can hold an account with no route (a plan with no branches); it has nothing to list, and the note must not read as "nothing is needed". Documents come in the order a walk of the result meets them (accounts in plan order, routes in order, each route's checklist before its packages); they are not sorted by importance.

The list never says that one copy of a document works at every bank. "Every account" means the same document key appears in every plan; each bank's own name and form for it sit beside it, and a notice on the list says "This is guidance, not legal advice, and the bank's current policy governs." (the closing sentence of the counter sheet's notice; `test_wording.py` keeps the two the same).

With a source of drawings (below) the open list also has a bar of two buttons, "Pictures" (pressed to start with) and "Full text", and a wide button that hands the phone to someone who can read. In Pictures each document shows its drawing, its name and its tags, and the banks' own wording steps aside; in Full text every word shows, as before, with a smaller drawing beside each name. The helper button shows the full text and puts the focus on the button for it. The bar is there only while the list is open and at least one drawing was drawn: with no source, or one that fails or gives no `<svg>`, the list is exactly what it was and every word shows, so a reader is never left with neither. The banks' own words are marked `lang="en"` on a Hindi list. There is no print button: the counter sheet is the page that prints.

Under the open list, after it, a wide button "Share the list" hands the phone's share sheet the list as plain text (`shareText` in `gather.js`): the title, each document under its plain name with the words each bank uses for it and how much it is needed, a note for an account with nothing to list, and the closing notice, in the language of the list. It holds only the list's own words, so nothing the family typed can be in it. Accounts that read the same on a document share one line; a line for fewer accounts than the case has names them. With no share sheet, or one that refuses, the button copies the text and says "The list is copied. Paste it into a message."; with neither it says "The list could not be shared or copied. Read it here, or take a screenshot."; a person who closes the share sheet gets no message and nothing is copied. The message goes with the next tap, new result, new language or new source of drawings. The button and its two messages are new on 4 December 2026; the author read their Hindi on 5 December 2026 (not an independent review), and `UNREVIEWED` in `strings.js` is empty.

The list makes no request, calls no model, fires no event and keeps nothing in the browser (the share sheet and the clipboard are the phone's own, reached only when the person taps the button). It has no rule of its own: every name, form and need comes from the result.

### How a page uses it

| What | How |
|---|---|
| Give it a result | Set `list.result` (the `CaseResult`). The list is hidden until the result has at least one account. A result with no accounts, or anything that is not a result, hides it and empties it |
| The case | The slots hand every extra a `case`; this list ignores it |
| Language | The `lang` attribute: `hi` is Hindi, anything else is English. The words inside carry their own `lang`, whatever the page around them is |
| Drawings | Set `list.icon` to a function from a document's key to an `<svg>` (the main page gives it its own `icon`, `static/app.js`). Anything but a function is no source. A source that throws, or gives anything but an `<svg>`, counts as no drawing for that document. Each drawing is hidden from a screen reader |
| Open and close | One toggle button (`aria-expanded`, `aria-controls`). It starts closed. It keeps its state and its focus through a new result, a new language, a new source of drawings, and a spell with no result. The mode (Pictures or Full text) is kept the same way |
| Share | Nothing to give it. The button under the open list uses `navigator.share` and then `navigator.clipboard`, when the browser has them (both need a secure page) |
| Events | None |

A page must load `/static/extras/gather/gather-list.js` and `gather-list.css`; the script imports `gather.js` and `strings.js` from the same folder. Its content security policy needs `script-src 'self'` and `style-src 'self'` and nothing else for the list. There is no route to mount: `extras.gather.FLAG` names the flag and `extras.gather.router` is empty.

### Evidence

| Concern | Where it is tested |
|---|---|
| The grouping: documents by shared key, common or some, the five tags and their order, each bank's names and forms kept once, order of the walk, odd data skipped without a throw, a frozen result read and never written, the three stored sample results, and two of them put together; the shared text (`shareText`): one account, several tags, accounts that read alike on one line, the line that names fewer accounts, the same words with a different need, an account with nothing to list, the two-bank sample word for word, Hindi, nothing to list, and a frozen list read and never written | `gather/web_tests/gather.test.mjs` (45 tests) |
| The words: every document, bank and kind of account the contract has is named and nothing else, the document names are the contract's own, shared words are the what-if panel's own, every Hindi text is Devanagari and not the English again, one line of plain text each, `say` and the account heading, and no line of the list waits for the author's review (the three lines of the switch were reviewed on 3 Dec 2026 and the three of the Share button on 5 Dec 2026) | `gather/web_tests/strings.test.mjs` (23 tests) |
| The notice ends as the counter sheet's notice does, in both languages | `gather/test_wording.py` (2 tests; shown to fail when either side is changed) |
| The 68 Node tests run under pytest | `gather/test_web.py` |
| The shipped files: the exact set of files, names the demo server will serve, nothing reaches outside the page, no call that writes markup, no storage, no network call, imports only from the list's own folder, nothing inline on the demo page, colours only from the palette with contrast pairs (4.5 to 1 for text, 3 to 1 for the focus ring), the focus ring never removed, `hidden` always wins | `gather/test_static.py` (32 tests) |
| The flag name and the empty router | `gather/test_init.py` |
| In a real browser: the demo page opens on its first sample with the list closed; keyboard-only open, close and back; nothing or garbage given leaves it hidden and empty; open and close by click with `aria-expanded`; every sample, in both languages, shows exactly what the grouping says as plain list markup; the first sample read line by line in English, in Hindi and in a language the list does not have (which gets English); one account, several accounts, an account with nothing to list (the note's own words are pinned by hand in both languages); a document with no name, form or known need; state and focus kept through a new result, a new language and a gap; a result set before the element was defined; the result reads back as it was given and as nothing once cleared; an element taken out of the page and put back keeps its toggle, its id and its open state; text written inside the element before it connects is replaced by the list; a case given with the result is ignored and the result is never written to; no event fired; two lists on one page; markup and names every object has are shown as text and run nothing; the demo page's picker and language box; the toggle is at least 44 px high, a closed list takes up no room, every piece of text is at least 4.5 to 1 against its background and the focus ring at least 3 to 1, in both languages. With drawings (added 1 Dec 2026): with no source, a source that throws or one that gives no drawing, the list is as it was; every document gets its own drawing, first in its entry and hidden from a screen reader; the bar offers Pictures and Full text and the mode decides which words show; the bar speaks the list's language and keeps the mode through a change of language; a keyboard alone reaches the modes and the helper and the focus stays on the button just pressed; a source handed over late, or taken away, redraws the list at once and keeps it open; two lists keep their own mode; the bar and the drawings are big enough and readable; the bank's words are marked English on a Hindi list; no event is fired and nothing is written to. With the Share button (added 4 Dec 2026, with the share sheet and the clipboard stood in for): the button shows only while the list is open and speaks the list's language; it gives the share sheet the list as plain text and nothing else; with no share sheet, or one that refuses, it copies the list and says so; with neither it says that, and a new language or a new result takes the message away; a closed share sheet leaves everything as it was; a keyboard reaches the button after the list and presses it; two lists share on their own; the button is at least 44 px high and its message readable; no event is fired and nothing is stored | `gather/test_browser.py` (runs `gather/browser_tests/browser.test.mjs`, 39 tests) |
| On the main page, in a real browser (`web_tests/browser/page.mjs`, with every extra on): each document in the open list has the page's own drawing for it, left out for a screen reader and at least 48 px wide in Pictures; Pictures and Full text change what shows; the helper shows the full text and moves the focus to its button; the same in Hindi; every scene ends with the page's checks (names, headings, `lang`, target sizes, reflow at 320 px) | the scenes "the gathering list draws each document with the page's own drawing, and Pictures and Full text change what a reader sees" and "in Hindi, the gathering list's bar speaks Hindi and the drawings stay" |
| The demo server serves the page and its files | `test_demo_server.py` |
| The grouping against what the real engine returns (extras never import the engine, so this was a scratch script outside the repository; no network) | 20,000 random cases went through `engine.route`: 2,691 gave a result and 17,309 raised `Unsupported`. The 2,691 results hold 3,531 accounts (2,047 results with one account, 644 with several). For each, the list's grouping was compared with a second, independent walk of the result: 0 differences. No exception, the result was never written to, no document was listed twice, every document key had words in both languages, and every listed document had a need and its bank's words. 13 of the contract's 14 document keys came up. The random cases are not a sample of real use |

Mutation checks (a scratch script that changes one line of the code and expects a test to fail), kept outside the repository. "Caught" means the test run failed:

| Target | Result |
|---|---|
| `gather.js` and `strings.js` | 36 of 36 caught by the Node tests (before the drawings and the switch were added; not repeated since) |
| `gather-list.js` | (before the drawings and the switch were added; not repeated since) 77 of 77 caught by the browser test and the shipped-file test. On the first run 74 were caught and 3 survived: the result getter giving nothing, the list rebuilt on every attach, and the list appended to the host instead of put in place of what was there. Each survivor got a new browser test and was then caught on a single re-run; the full set of 77 was run again after that: 77 caught, 0 survived, 0 not applied |

Each change was checked to apply once and the file was restored and compared by hash after each. The mutation checks were run after the tests existed; they are the evidence that the tests can fail, not a red phase. For the element itself, the browser test was run red first (the element did not exist) and the shipped file was written from it; an earlier draft of the element, written before its test, was moved out of the repository and not shipped.

### Known limits

- It is on the main page, under the plan, and the page scenes run it against the plan the real engine makes (the models are stand-ins). Another page has to place it in `result-toolbar`, set `result` and, for drawings, set `icon`.
- The drawings are the main page's own small set (`static/icons.js`), one for each document key. They have not been tried with the people the page is for, and whether a drawing tells a reader which paper it means is unknown.
- The Hindi of the list's own lines (`static/extras/gather/strings.js`) was reviewed by the project owner on 28 November 2026 and, for the three lines of the switch ("Pictures", "Full text" and the helper) written on 1 December 2026, on 3 December 2026, and for the three lines of the Share button written on 4 December 2026, on 5 December 2026 (not an independent review); `UNREVIEWED` is empty. A line added or changed later goes in it, and while one waits the page keeps "Listen" silent in Hindi. The list itself says nothing about it on screen. The names of banks, kinds of account and documents are the what-if panel's words, which the project owner reviewed on 25 November 2026 (not an independent review), and the notice ends with the counter sheet's reviewed sentence. The three document names the 25 November review rewrote carry the reviewed wording.
- "Listed for every account" means the same document key; it is not a claim that the banks accept the same paper. The list can only be as good as the document keys the result gives it: it does not check that two banks' papers are really interchangeable.
- Many accounts have nothing to list. In the scratch run against the real engine, 1,643 of the 3,531 accounts in the results that came back were plans with no routes (the contract allows that only with a `not_stated` note: the sources are silent), and each of those listed no document. The random cases over-produce combinations the engine has no answer for, so this is not a rate of real use. For such an account the list says "No documents are listed for this account. That does not mean none are needed; confirm with the branch."; it does not know why the plan is empty.
- Browser tests ran in Edge, headless, on one machine. The layout at narrow widths and in other browsers is untested.

### Files

| File | Job |
|---|---|
| `gather/__init__.py` | `FLAG` and the exported (empty) `router` |
| `static/extras/gather/gather-list.js`, `.css` | The `<gather-list>` element |
| `static/extras/gather/gather.js` | The grouping, as a pure function (`gatherList`, `bankWords`) |
| `static/extras/gather/strings.js` | The list's words in English and Hindi |
| `static/extras/gather/demo.html`, `.js`, `.css` | The standalone demo page and its stand-in for the case page |
| `gather/web_tests/`, `gather/browser_tests/` | The Node tests and the real-browser test |
| `gather/test_web.py`, `test_static.py`, `test_browser.py`, `test_init.py`, `test_wording.py` | pytest: runs the Node tests, checks the shipped files, runs the browser test, checks the flag, pins the notice to the counter sheet's |

## Voice input control

`<voice-input>` (`static/extras/voice/voice-input.js`, with `voice-input.css`) goes in the page slot `intake-input`. The user agrees to a notice, records up to 60 seconds, reviews and corrects the transcript, and presses "Use this text"; the element then fires a bubbling, composed `voice-transcript` event with `{text}`, and the host page decides what to do with it. `static/extras/voice/demo.html` runs it on its own.

- **Consent first.** The recorder stays off until the user presses "I understand, continue". The notice reads: "Your recording is sent to a third-party speech-to-text service (the Meta Model API) to turn it into text. That service may keep the recording and may use it to improve its products, including AI models. This site cannot see, control or delete that. Voice input is for people aged 18 or over. The speech service does not allow voice input from some countries, among them China, Pakistan and Russia. If you are in one of them, please type instead. Do not say names, account numbers, Aadhaar, PAN or phone numbers." It says "may" because it is not yet confirmed that this account is on the provider's Standard setting (the provider's policy lists the speech model as Standard, read on 29 Nov 2026); it must match the privacy page, which says the same.
- **Recording.** A visible timer and a hard stop at 60 seconds. The page decodes and resamples the recording to a 16 kHz mono 16-bit WAV (`wav.js`) and sends it to `POST /api/voice/transcribe` with the consent header. The server stays the trust boundary: the browser's checks are for the user's benefit only.
- **No storage.** No `localStorage`, `sessionStorage`, cookies or IndexedDB (checked in a real browser). No third-party script, font or address (checked in a real browser: the page asks only for its own files and the voice route).
- **Text, not markup.** Every node is built with `createElement` and `textContent`. The server's error text is never shown: each server error code maps to fixed text in `messages.js`.
- **Accessibility.** Keyboard operable, every control labelled, an `aria-live` status, a `lang` attribute on Hindi text, visible focus, and contrast probed in the browser for the states the tests reach.
- **Language.** The control's words are English, or Hindi when the host page writes `lang="hi"` on `<voice-input>`, before or after the element is on the page (`hi` and `hi-IN` count; any other value means English, and the attribute is rewritten to `en`). The Hindi (the `*_HI` tables in `messages.js`) was reviewed by the project owner on 28 November 2026 (not an independent review), so `HINDI_REVIEWED` is true and the control shows no draft notice; while the flag is false it shows one at the top, in Hindi. Changing `lang` while the control is in use keeps its phase, the transcript text and caret, the focus and the language the user chose to speak.
- **Typing always works.** If voice is off, unsupported, denied the microphone or fails, the control says so in plain text and nothing else on the page depends on it.

### Voice evidence

| Concern | Where it is tested |
|---|---|
| The control's state machine, the WAV encoder, the recorder, the upload, the messages | 114 Node unit tests in `extras/voice/web_tests/` (run from `test_web.py`), 10 of them on the Hindi (`hindi.test.mjs`) |
| Static checks: no storage calls, no third-party address, no `innerHTML`, files shipped | `test_static.py` |
| The control in a real browser: keyboard path, consent gate, fake microphone, held and answered requests, error mapping, accessibility tree, focus, contrast, no storage, only own requests | 29 browser tests in `extras/voice/browser_tests/browser.test.mjs` (run from `test_browser.py`), 7 of them in Hindi: from the start, by keyboard, a switch of language in the middle of a review, refusals, voice off, and an unknown `lang` |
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
| `SPEECH_API_URL` | none | an `https` address, or an `http` address on this machine (tests only); plain ASCII, no user name or password in it | The full address one clip is posted to |
| `SPEECH_MODEL` | none | non-empty text | The speech model to ask for |
| `SPEECH_API_KEY` | none | plain ASCII, no spaces | The key for the speech-to-text API. Server side only: never in the repo, a page, a log or a message |

An unusable setting keeps voice off and logs the setting's name, never its value.

The voice routes exist only when the flag is on **and** `VOICE_LEDGER_PATH` and all three `SPEECH_*` settings are in the process environment when `extras.voice` is imported (five settings in all). With the flag on and none of the three `SPEECH_*` settings set, the router is empty and the log says no transcriber is wired. With only some of them set, or one unusable, the router is empty and the log names the setting, never its value. With the flag off nothing is read and nothing is logged, even if a `SPEECH_*` setting is left over. Making the client opens no connection.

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
| The live client sends what the docs describe, and only to a safe address | `test_live_transcriber.py` (101 tests, all against a stand-in server on this machine): the body parts, the headers, a new boundary for every request, Hindi and English, silence, and the checks on the address, key, model and timeout |
| The live client fails safe | the same file: one POST and no retry on every error status, no redirect followed, no proxy setting read from the environment, a reply cut off at 256 KB (one byte over is refused), a silent or trickling service given up on, errors that repeat no address, key or reply text, nothing logged and the key not in its text form |
| `402` means the budget is used up | `test_a_payment_required_answer_means_the_budget_is_used_up` pins the mapping. The mapping is an **unverified guess** (see "Live speech-to-text") |
| The wiring from the environment | `test_init.py`: no routes with the flag off, or with the flag on and no speech setting, or with one missing (the log names it); nothing logged with the flag off even when a speech setting is left over; both routes with the flag, the ledger path and the three speech settings |

Mutation check of the live client and its wiring (outside the repository): 63 mutants (the address, key, model and timeout checks, the body and headers, the error mapping, the reply limits, the settings and the wiring), 63 caught, 0 survived, and the two changed files were restored byte for byte afterwards. No test or mutant looks at closing the error reply.

### Known limits

- The ledger counts only calls this app made. It cannot see the speech service's own balance, so it bounds this app's use and does not guarantee that nothing is charged. If a payment card is on the speech account (it is on the author's, 29 Nov 2026), the balance is no stop either: the provider may bill the card once the credit is used up.
- The ledger resets if its file is deleted, and on a host whose disk is wiped on each deploy. Point `VOICE_LEDGER_PATH` at storage that lasts.
- One worker only. The ledger lock and the rate limiters are per process; with several workers each would have its own count.
- A per-client cap can be dodged by a client with many addresses. The shared cap and the ledger still bound the total.
- With `VOICE_TRUSTED_PROXY_HOPS=0` everyone behind one proxy shares a single bucket. With the wrong hop count an unusable header falls back to the address the proxy connects from.
- There is no timeout in the app for a client that sends its body very slowly. The host's proxy should enforce one.
- A speech call that hangs is answered after `VOICE_TIMEOUT_S`, but its worker thread runs until the call itself ends. How many can pile up is bounded only by the rate limits and the timeout.
- A leaked key for the speech service would bypass the ledger. The key must live only in the host's secret store, never in the repo, a log, a page or a message.
- With the live client switched on, the audio goes to a third-party speech-to-text API. The privacy page must say so. The provider's terms were read on 29 Nov 2026: its policy lists the speech model as a Standard model, whose terms say the provider acts as a processor and does not train on submitted content; no retention period is set; end users must be 18 or over; and it forbids offering the product to users in 21 listed territories (India is not one). The author's console check of 29 Nov 2026 found no tier or data-use setting shown for the account, the stored content listed with no way to delete it, and a payment card on the account. Still unverified: that the account is on the Standard setting, whether the provider deletes content on request, the retention period in practice, and what the free credits change (see `docs/READINESS.md`, Voice).
- The live client has made two real calls: a silent one-second clip (HTTP 200, an empty transcript) and, on 1 Dec 2026, one English sentence read aloud by the author (HTTP 200, the words came back as read). Its request shape comes from the provider's reference docs as read on 2026-11-24; those two calls are all that was checked against the live service, so how it handles other voices, Hindi, Hinglish and the error codes is untested (see "Live speech-to-text").
- The page that mounts this router must keep debug mode off and the automatic API docs page off in production.
- Hinglish (Hindi written in Latin letters) is untested for speech input. Hindi and English are the two languages the route accepts.

### Live speech-to-text

`LiveTranscriber` in `voice/transcribe.py` is the real client. It uses the standard library only and sends one POST per clip. It accepts an `https` address, or an `http` address on this machine for tests, and nothing else. It never retries (the ledger books one worst-case clip per request, and whether a failed call is billed is not known), follows no redirect (a redirect would carry the key to whatever address the service named) and reads no proxy setting from the environment. A reply is cut off at 256 KB, and once a reply has started it must finish within `timeout_s` (20 seconds unless given; the same number is the wait for the service to answer or to send its next piece, and the route's own `VOICE_TIMEOUT_S` still frees the request). Its errors are fixed text: they never hold the address, the key or anything the service sent. Only `UpstreamError`, `BudgetExhausted` and `ValueError` (an unsupported language, or a clip that is not bytes) leave it.

**It has made two real calls:** a silent one-second clip, which got HTTP 200 and an empty transcript, and, on 1 Dec 2026, one English sentence read aloud by the author, which got HTTP 200 and the words as read. Apart from those it has been run only against a stand-in server on this machine. Its request shape comes from the provider's reference docs as read on 2026-11-24 (a condensed copy). Two guesses are still unchecked, because neither call failed:

- HTTP `402` is read as "the budget is used up" and switches voice off for good. The docs list 400, 413, 429 and 500, not 402. A `402` that means something else also switches voice off, which fails closed. The ledger, not this mapping, is the real stop.
- The ledger's price of $0.18 per hour of audio (see "Spend ledger").

The exported `extras.voice.router` is built once, when the package is imported, from the process environment. It carries the routes only when the five settings above are all present. A page that mounts it as it is gets voice only with those five set:

```python
from extras.voice import router                       # empty unless the flag and all five settings are in the environment
# or, to wire a different transcriber (a fake in a test, say):
from extras.voice import build
router = build(os.environ, SomeTranscriber())         # empty unless the flag, the ledger path and a transcriber are all present
```

### Files

| File | Job |
|---|---|
| `voice/audio.py` | WAV check from the bytes: format, length, size |
| `voice/config.py` | Reads and validates the settings |
| `voice/ledger.py` | Spend ledger |
| `limiter.py` (in `extras/`, shared with the sheet) | Per-minute caps and the client address |
| `voice/transcribe.py` | The transcriber interface, a fake for tests and the demo, the live client (`LiveTranscriber`) and `from_env`, which makes it from the three `SPEECH_*` settings |
| `voice/routes.py` | The two endpoints and the order of checks |
| `voice/__init__.py` | `build(environ, transcriber)`, and the exported `router`, built once at import from the process environment (the live client is made only when the flag is on) |
| `static/extras/voice/` | The `<voice-input>` element: `voice-input.js` and `.css`, `controller.js` (state machine), `recorder.js`, `wav.js`, `upload.js`, `messages.js`, and `demo.html`, `.js`, `.css` |
| `demo_server.py` | Local demo server for the voice control, the counter sheet, the what-if panel and the gathering list (see "Try them without the main app") |

## Case copilot

`POST /api/copilot` takes a case, a question in English or Hindi and the earlier turns of the talk. A model reads the question and may call a tool, `route`, with the facts of the case the question changes ("what if there were a will?"). The rule engine answers for the changed case, and the reply holds the engine's own differences and citations next to the model's words. When the host also gives `build` a `status`, the model has a second tool, `source_freshness`, for "are these rules current?": the reply then holds a list of the days the sources were last checked, written by the server in the app's own words, and none of the model's words.

**The back end and the page element exist, and the host's adapter has been run against a real model.** `<case-copilot>` (`static/extras/copilot/`, with a demo page of its own) asks `POST /api/copilot` and shows the answer; its words are in English and Hindi (`strings.js`). The demo server runs it against `DemoCopilotModel`, a stand-in with fixed turns, and the tests run the back end against `ScriptedModel`. The adapter that calls a real model is the host's (`CopilotModel` in the host's `app/llm.py`); it is not part of this package. The panel's Hindi was reviewed by the project owner: the lines it shares with the what-if panel and the counter sheet on 25 November 2026, the new lines on 28 November 2026 (neither is an independent review). `HINDI_REVIEWED` was false from 2 December 2026, while two lines waited for review (the sentence of its tick box, written on 2 December, and the heading of the list of checked days, written on 3 December); the owner read both on 4 December 2026, so it is true and the panel shows no draft notice. A line that changes without a review brings the notice back. The limit written under that list is the page's own reviewed `checks.limit`, and the line for each source is the stamps' own line (`extras/stamps.py`), both reviewed on 3 December 2026. Its message for a press without the tick is the page's own `consent.needed`, which the owner reviewed on 3 December 2026.

### Endpoint

| Route | Request | Success reply |
|---|---|---|
| `POST /api/copilot` | `application/json`, no query string, at most 98,304 bytes: `case` (the contract's `Case`), `question` (at most 400 characters), `lang` (`en` or `hi`) and `history` (at most 6 entries, each `{"role": "user" or "assistant", "text": ...}` with at most 800 characters; the page sends the earlier turns back each time and the server keeps none) | `200` JSON, with `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `Cache-Control: no-store`: `{"answered": false}`, or `{"answered": true, "scenarios": [...], "explanation": null or a string}`, or, after a call of `source_freshness`, `{"answered": true, "scenarios": [...], "freshness": [...], "explanation": null}` |

- `scenarios` has one record for each successful tool call: `assumed` (each fact that really changed, with its old and new value), `diff` (how the routes and documents differ from the case as it stands) and `citations` (the passages behind the difference). It is the engine's data. The model writes none of it, so nothing it says can add a route, a document or a citation.
- `explanation` is the model's closing words. They are returned only if `explain.guard` passes them: plain text on one line, at most 800 characters, no control or invisible character, and every figure written in digits is one that the person or the rule engine gave the model. Otherwise it is `null` and the page has the differences alone. The guard looks at digits only: a number written in words passes.
- `freshness` is there only after a call of `source_freshness`, and then `explanation` is always `null`: whatever the model says about the days, or about what is current, is not the app's to show. It has one entry for each source the case result and the scenarios cite, in the order they are first cited: `{"title": the source's own English title, "text": {"en": ..., "hi": ...}}`, written by the server from `status()` as it is when the talk ends, once for the question however often the model asked, with the day written 2026-12-03. A source's line is that of its weakest passage: a passage not found again makes it say so, and passages whose stamps differ, or that have none, give "No recent check on record." The list is empty when nothing is cited; with no scenario and no line the reply is `{"answered": false}`.
- `answered: false` means no tool call succeeded and no list was made (the question is not about the claim, or every call was refused). The reply carries no model text.

### Errors

Every error is `{"error": {"code": str, "message": str}}`, with the same three headers. Each message is fixed text and never contains a value from the request, the rules or the model. A page reads `error.code`.

| Code | Status | When |
|---|---|---|
| `bad_request` | 400 | A query string, a content type other than JSON, a body that is not the request above (unknown fields, a bad `lang`, too many history entries, a control or invisible character, a blank question) |
| `personal_data` | 422 | The question, a history entry or an account id has the shape of an account number (nine digits or more), an Aadhaar number, a mobile number or a PAN |
| `too_large` | 413 | The body is over 98,304 bytes. It stops reading at the limit and does not buffer the rest |
| `rate_limited` | 429 | Over the per-address limit, or over the shared limit for questions that reach the model. Has `Retry-After` |
| `no_route` | 422 | The rule engine has no sourced answer for the case as it stands (the engine's own error class, given to `build`) |
| `copilot_failed` | 500 | The route function or the model failed in a way that is not a timeout or an unavailable model, or the model returned something that is not a `Turn` |
| `copilot_unavailable` | 503 | The model reported itself unavailable, or the question took longer than `COPILOT_TIMEOUT_S` |

The personal-data check is a screen, not a guarantee: a name, or a number spelled out in words, passes it.

### Order of checks

1. The per-address limit counts every request, valid or not.
2. The query string and the content type.
3. The body, read in pieces up to the limit.
4. The request schema, then the personal-data screen.
5. The rule engine on the case as it stands (`no_route` or `copilot_failed` here, before any model spend).
6. The shared limit, which counts only questions that get this far: it is the cap on how fast the model's bill can grow.
7. The talk with the model: up to `COPILOT_MAX_STEPS` model turns and `COPILOT_MAX_TOOL_CALLS` tool calls, all inside `COPILOT_TIMEOUT_S`. A tool call that the model got wrong (a fact the tool does not have, an account that is not in the case, a changed case the rules have no answer for) goes back to the model as a short error that names places and never values; the question is not failed for it. A call of `source_freshness` goes back as a fixed text (what the model sent with it is ignored) and counts as a tool call. The list is made once, after the talk, from `status()`; if that fails the answer is `copilot_failed`, and only the name of the exception's type is logged.

### What the tool can and cannot change

It can set `claimant_role`, `will`, `will_probated`, `dispute` and `restraining_order` on the case, and `holders`, `survivorship`, `other_holder_alive`, `nominee` and `balance` on an account that is in the case. Its schema has no field to add or drop an account, to change a bank, a kind or an account id, or to touch what is out of scope. A request for any of those is an error, never a changed case. The engine's result reaches the model in English only and without citations. `source_freshness` changes nothing: it takes no arguments, and the text it returns to the model names no day and no source.

### Settings (environment)

| Variable | Default | Allowed | Meaning |
|---|---|---|---|
| `FEATURE_COPILOT` | off | `1` or `true`, any case | Turns the copilot on |
| `COPILOT_PER_IP_PER_MIN` | 6 | 1 to 1000 | Requests per client address per minute |
| `COPILOT_GLOBAL_PER_MIN` | 30 | 1 to 1000 | Questions per minute that reach the model, all visitors together |
| `COPILOT_MAX_STEPS` | 4 | 1 to 8 | Model turns for one question |
| `COPILOT_MAX_TOOL_CALLS` | 3 | 1 to 6 | Tool calls for one question, over all its turns |
| `COPILOT_MAX_TOKENS` | 700 | 100 to 4000 | The most the model may write in one turn |
| `COPILOT_TIMEOUT_S` | 40 | 1 to 120 | Seconds for the whole question |
| `COPILOT_TRUSTED_PROXY_HOPS` | 0 | 0 to 5 | How many proxies in front of the app may be believed about the client address |

A setting that is not a whole number in its range keeps the copilot off and logs an error that names the setting and never its value.

### How core mounts it

```python
import engine
from extras.copilot import build
app.include_router(build(os.environ, engine.route, model, no_route=(engine.Unsupported,), status=checks.status))
```

`build` returns an empty router when the flag is off (silently), when the route function or the model is `None`, or when a setting is unusable (one logged error each). Arguments that cannot work at all (a route function that cannot be called, a model without `next_turn`, a `no_route` that is not an exception class or a tuple of them, a `status` that cannot be called) raise at start-up instead of failing on the first question. `status` is optional: a function with no arguments that returns what `Checks.status` of the host's `app/readcheck.py` returns (`{"live": ..., "hand": ..., "titles": ...}`). Without it the second tool does not exist, and the instructions and the tool list are as they were. The exported `extras.copilot.router` is empty on purpose.

`model` has one blocking method, `next_turn(system, messages, tools, max_tokens) -> Turn`, described in `copilot/model.py` (`Turn`, `ToolCall`, `Message`, `ModelUnavailable` and the `ScriptedModel` used by the tests). The adapter for a real provider turns the tool definition into that provider's shape, decodes the arguments to an object, and raises `ModelUnavailable` when the provider cannot be reached.

### Known limits

- **The adapter needs its own client timeout, shorter than `COPILOT_TIMEOUT_S`.** The route runs the blocking call in a thread and stops waiting when the time is up, but a Python thread cannot be stopped from outside: a slow call goes on after its question has been answered with a 503. The copilot cannot bound it.
- **The copilot has no spend ledger.** It has per-minute limits only. A limit on money, and a refusal when the budget is used up (raise `ModelUnavailable`), belong in the adapter. The two limiters are in memory: they start again from zero when the process restarts, and with several processes each has its own count.
- The explicit deadline check in `routes.py` is redundant on the two Python versions tried (3.11.9 and 3.14.10): there `wait_for` raises before it starts the call once its time is spent. 3.12 and 3.13 were not tried, and nothing is claimed for them.
- The numbers rule checks digits only. A figure in words, or a claim that has no figure in it, is not checked. Nothing checks that the model's words are true to the engine's answer beyond that, which is why the differences and citations are shown from the engine's data and the words are labelled as automated.
- Hindi in the model's reply is the model's own. It is not reviewed and no test judges it.
- **The list says what the stamps say, and no more.** A day shows that the quoted words were in a file on that day (or, for a source checked by hand, that the author compared the saved copy with the file), not that nothing else changed. Whenever the model called `source_freshness`, its words are dropped, so a question that also asked what a rule change would do keeps its scenario and loses its summary.
- There is no account, no session and no bot protection. Apart from the request schema and the body limit, the per-minute limits and the personal-data screen are what stand between a visitor and the model.

### Evidence

- `pytest extras/copilot` was 646 passed on 25 November. It covers the settings, the screen and the numbers rule, the tool's schema and arguments, the summary of an engine result and its diff, the router (every error, the order of checks, the limits, a model that is slow, absent or broken, a route function that is not what it should be), the build function and the model port.
- `extras/copilot/test_parity.py` runs the same pairs of results through the summary and through the what-if panel's `diff.js` and requires the same differences. It is skipped, with the reason shown by `-rs`, when Node is not installed.
- Mutation checks (one plausible bug applied at a time, the test files run, the file put back byte for byte): `tools.py` and `summary.py`, 119 mutants, none survived; `__init__.py`, 21 of 21 caught; `routes.py`, 153 mutants, 149 caught and 4 accepted as equivalent (the body limit plus or minus one, which any limit that holds the largest valid request satisfies, and the deadline check on the two Python versions above). Not checked this way: `screen.py`, `explain.py`, `model.py` and `config.py`, which passed on their first run, so their tests are unproven against a bug until they are.
- `copilot/test_freshness.py` and the tests added on 3 December 2026 to `test_routes.py`, `test_init.py`, `app/test_mount.py` and `extras/test_stamps.py` cover the second tool; the page's controller, strings and element have node tests and three browser scenes. Mutation checks of the new code (66 mutants over the server, the wiring and the page): 63 were caught on the first run; two that were not (the reply's "listed" sentence, and the model's words when the list is empty) now have tests that fail under them, and the third (the list drawn after the summary instead of before it) is equivalent, because the page never receives both. One run against a real model (Claude Haiku 4.5, seven questions, 3 December 2026) is in `docs/design/olostep-checks.md`.
- The tests in this package never call a real model. The host has run its adapter against a real model, but nothing measures how well a model answers copilot questions: the host's evaluation covers its intake reader and its question answerer, not the copilot.

### Files

| File | Job |
|---|---|
| `copilot/config.py` | Reads and validates the settings |
| `copilot/screen.py` | `clean` (one line of plain text or a refusal) and `personal_data` |
| `copilot/explain.py` | `guard`: the numbers rule for the model's words |
| `copilot/tools.py` | The first tool, `route`: its schema, its arguments and applying the changes to a case |
| `copilot/freshness.py` | The second tool, `source_freshness`: its schema, its fixed reply and the list of the days the sources were last checked |
| `copilot/summary.py` | The English view of a result for the model, and the difference between two results |
| `copilot/model.py` | The model port, `ScriptedModel` and `ModelUnavailable` |
| `copilot/routes.py` | The endpoint, the order of checks and the talk with the model |
| `copilot/__init__.py` | `build(environ, route_fn, model, no_route, status)` and the empty exported `router` |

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

Two tools are needed at test time only and are not packages of the project: Node (its built-in test runner, `fetch` and `WebSocket`; no npm package is used) and a Chrome-family browser (Edge or Chrome, run headless and driven over the DevTools protocol on a throwaway profile). Neither ships with the app. The extras ship plain HTML, ES modules and CSS with no build step (the app's server leaves comments out of the scripts and styles it sends), no CDN script, no web font and no analytics.

Running the tests prints one deprecation warning from the test client of the pinned Starlette and httpx versions. It is not silenced.

## Running the tests

From the repository root, with the root requirements installed:

```
python -m pytest extras -q -rs
```

`-rs` lists any skipped test with its reason. On the last full run (25 November, on commit `c2d6ea4` plus the changes that apply the project owner's Hindi review) the extras suite was 1642 passed with nothing skipped and one warning (a deprecation notice from a library), in about 54 seconds, and `pytest contract engine` was 282 passed. The 1642 split as 646 under `extras/copilot`, 429 under `extras/voice`, 345 under `extras/counter_sheet`, 150 in the files at the top of `extras/`, 38 under `extras/gather` and 34 under `extras/whatif`. The copilot's two parity tests need Node and are skipped, with the reason shown by `-rs`, without it. The Node unit tests can also be run directly: `node --test extras/voice/web_tests/` was 104 passed, `node --test extras/whatif/web_tests/` was 88 passed and `node --test extras/gather/web_tests/` was 56 passed (pytest runs all three as well). The browser tests (what-if 12, gathering list 21, counter sheet 3) run only inside pytest. `extras/test_hindi_review.py` fails if a word the project owner replaced in the Hindi review is back in any file under `extras/` or `static/extras/`, or if any such file is not stored in Unicode NFC. One extra alone: `python -m pytest extras/gather -q -rs` was 38 passed and `python -m pytest extras/whatif -q -rs` was 34 passed.

| Variable | Effect |
|---|---|
| `VOICE_BROWSER` | Path of the Chrome-family browser all four browser tests (voice, counter sheet, what-if, gathering list) should use. Without it, Edge or Chrome is looked for in the usual places. If Node or a browser is not found, the browser tests skip and `-rs` says why. Run them one at a time: each starts a browser and a local server |
| `VOICE_BROWSER_SLOW` | `1` runs the voice control's 65-second hard-cap test, which is skipped otherwise |
| `SHEET_PDF_DIR` | A folder in which the sheet's browser test keeps the PDFs it prints, for a look |

`python -m pytest extras/counter_sheet/test_browser.py -rP` shows the measured page counts. No test makes a network call outside the local machine (a fixture in `extras/conftest.py` fails any other connection), reads a credential file or needs one.
