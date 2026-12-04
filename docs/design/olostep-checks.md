# Olostep inside the product: the bank's own files, read again every day

Design note, 3 Dec 2026. Written before the code; the "My calls" part lists what the author did not decide and the builder did. After the
build the parts that came out differently were corrected in place, and "What building showed" at the end records what was measured.

## Intent

The product has one promise: every sentence in a plan is copied from a bank's or RBI's own document. Today a plan says when each
document was published or retrieved, and (page watch) whether the page where the bank lists its documents has changed. It cannot
say whether the file a plan quotes still says what the plan quotes. Olostep, a web-reading service, can read the live file each
day. The page then shows, beside each source, **when its words were last found again in the bank's own file**, and one place
lists every source with how and when it was checked. Olostep is in the product the reader sees, not only in a laptop tool.

## What the reader sees

```
Sources
1. <an SBI or HDFC document>, <place in it> (as of <date>)
   Checked <date>: still in the bank's file.
2. <an ICICI document or RBI's page>, <place in it> (as of <date>)
   Checked by hand <date>: same words as the bank's file.        (RBI's page: "... the page shows the same date and version.")

[v] How these sources are checked                                <- a native <details>, closed, at the end of the plan
    One paragraph on what Olostep does and what is checked by hand
    <each source of the plan> : Read again by Olostep on <date>.  /  Checked by hand on <date>.  /  No recent check on record.
    A check shows the quoted words were in the file that day. It does not show that nothing else changed.
```

A source with no recent real check shows nothing on its lines (no "unknown" badge, no guess) and "No recent check on record." in the
list. A passage that none of up to three readings found in the bank's file shows "Checked <date>: not found in the bank's file. It may
have changed. Ask the branch what applies now." That wording is deliberately weaker than "reads differently": the reader can fail
where the file did not change. A passage the reader cannot read (a table flattened into the wrong order, or one of the passages where
the reader is known to run words together) shows nothing from the live read, and no stamp at all unless the source is checked by hand.

## Goals

1. A stamp per source line in a plan and per passage an answer quotes (question box, chat, letter page): found again (live), looked at by hand, or reads differently. Nothing otherwise. An account that has a "reads differently" line also says so at its top, because its stamps sit at the foot of the plan. The counter sheet carries the same stamp under each clause it quotes.
2. A daily server job: for each source on an SBI or HDFC file address, ask Olostep for the file as text and look for every saved
   passage in it (the drift tool's second-reader rule, up to three readings because the conversion varies from call to call).
3. A "where these words come from" list of all 15 sources: state, date, and what the check does and does not show. Plain words. A plan ends with the list of the files it rests on; the first
   screen's "What this covers and how it works" ends, once it is pressed open, with the list of all 15.
4. The by-hand dates for ICICI and RBI come from a small record in the repo, written only when the author really looked.
5. No weight on a first visit beyond a few bytes: everything new loads when the first plan, or the first answer with a passage, is drawn, or when "What this covers and how it works" is pressed open.
6. The page works with Olostep off (hand stamps only) and with the model off.

## Non-goals

- No change to what a plan says or to the corpus. A "reads differently" result never edits anything: a person reads the file first.
- No link to a bank's or RBI's site, no download button for their forms (the author's rule, 3 Dec 2026).
- Nothing about a visitor goes to Olostep. Only the address of a public SBI or HDFC file goes, taken from the corpus, never from a request.
- No ICICI file and no RBI address ever goes to Olostep (ICICI's robots file disallows its PDFs; RBI's host blocks scripts).
- No storage: the free host's disk is ephemeral, so readings live in memory and the job runs again soon after a start.
- Not legal verification, and not a promise that a file is unchanged apart from the sentences quoted.

## Anti-goals (a failure even if it works)

- A tick that claims more than was checked. The words say exactly "these words were found again in the file on this date".
- A stamp that outlives its check. A reading older than three days claims nothing.
- Spending credits without a bound, or at a visitor's request.

## Constraints

- First-visit weight, measured 3 Dec 2026 at `b54ec50`: the page 68,548 of 69,000 bytes, the page with every extra on 115,932 of 117,000.
  So new text, code and style load lazily; raising a ceiling is the author's decision. The stamps' code, text and style are lazy
  (`static/sources.js`, `static/sources.css`, fetched only when the server says it has checks). The one paragraph for the privacy page
  did not fit, so the privacy page's 26 sentences moved to a file only that page loads (`static/privacy-strings.js`); no ceiling was
  raised, and the weights after that are 63,183 and 110,567 bytes.
- Every new line has a Hindi line. The author reviewed them on 3 Dec 2026 (not an independent review) and changed two.
- The key is a host setting (`OLOSTEP_API_KEY`), never logged or shown. Credits: about 5,000 left, most expiring 30 Dec 2026.
- The corpus's own rules hold: a stamp is built only from the saved passages and the reply's text; the reply's free text is never shown.

## Approaches considered

| | What | Why not / why |
|---|---|---|
| A | Plain download of each file and compare its bytes with the saved copy | Strongest and free, but a bank may refuse a cloud host's address, and Olostep would stay off the page. Kept as the laptop tool's control |
| **B** | **Daily Olostep read of the SBI and HDFC files, stamps on source lines, one list of sources (chosen)** | Visible in the product, spend bounded, honest wording |
| C | Olostep read when a plan is drawn | Fresh, but a wait of seconds and credits spent at a stranger's request |
| D | Olostep search or answers to widen what the app can answer | Breaks "no source, no answer" |

## Design

**Server, `app/readcheck.py` (standard library only).** The reader logic of `corpus/tools/drift.py` (`reader_of`, the up-to-three
readings loop, the two known reader artefacts) is copied here, because the tool needs PyMuPDF and the app must not; a test holds the
two copies together. One class, `Checks(data, hand, scrape, credits, ...)`: `run_once()` asks `credits()` first (a free call); under
the floor of 1,000 credits, or if the call fails, the run is skipped. Then for each source whose file address is on `sbi.bank.in`
or `www.hdfc.bank.in` it reads up to three times, stops the whole run if its credits for the run pass the cap of 40, and keeps per
source `{at, bad: [passage ids], unread: [passage ids]}` in memory (a failed read keeps the previous reading). `status()` returns only
readings no older than three days. A daemon thread runs it 90 s after a start and then every 24 h.

**The spend switch.** The key alone spends nothing (the page watch uses the same key and costs no credits). The daily read starts only
with `OLOSTEP_DAILY_READ=1` and a key; without it `/api/checks` still answers with the by-hand stamps.

**Route.** `GET /api/checks` answers from memory, never calls Olostep, and gives
`{"live": {source id: {date, bad, unread}}, "hand": {source id: {date, how}}, "titles": {source id: title}}`, where `titles` names all 15 sources in the corpus order (the ones with no check on
record too, so the page can list every source) and `how` is `copy` (the saved copy of the file was compared word for word) or `page` (only a page's date and version were compared). Dates,
passage ids and the corpus' own titles only; nothing from Olostep's reply. `/api/features` says `"checks": true` when the route exists, so the page never asks a server that has none.

**Hand record.** `corpus/checked-by-hand.json`: source id to `{date, how}`, ICICI and RBI sources only (a source on a live host is
refused when the file is loaded, and so is a date in the future). Changed only when the author has really looked.

**Page.** `render.js` gives each source line `data-source` and `data-passage`. After a plan is drawn `app.js` imports `sources.js`
once, and only when `/api/features` says `checks` (its own file, its own style sheet, its own two-language table); it fetches
`/api/checks` once, puts a `span.stamp` under each source line in place (no redraw, so the reader's focus stays), and appends the
closed `<details class="checks">` to the plan. Everything is set as text, never as markup. A language switch draws a new plan and
marks it afresh.

**Warning at the top.** After the stamps, `mark()` goes through each `section[aria-labelledby^="plan-"]` and asks `lostDay()` for the day of the latest check that did not find a passage the account
rests on. It reads the same stamps as the lines do (`stampFor`), so a passage the reader could not judge, a file checked by hand and a file with no check on record count as nothing. If there is such a
day, a `p.notice.checks-warn` ("Checked <day>: some of the words this plan quotes were not found in the bank's file. This plan may be out of date. Before you go, ask the branch what applies now.")
goes right after the account's Listen button (after its title when there is no button), so it is met before anything the plan says. It adds no ask, no style sheet and no move of the focus; its
Hindi line (`checks.warn`) was written after the author's review of 3 Dec 2026 and read by them on 4 Dec 2026 (the `UNREVIEWED` list of `sources.js` is empty).

**First screen.** The summary of "What this covers and how it works" carries an `onclick` (`listSources` in `app.js`), not a `toggle` hook, so a scene that sets `open` itself does not set it
off. Pressed to open it (not to fold it up), and only when `/api/features` says `checks`, it imports `sources.js` and calls `standing()`. That waits for the one ask and the one style sheet, reads
`titles` as data (`namedSources`: the object's own names, text values only), and appends the same closed list, for all 15 sources, at the end of that block. Pressed again it adds no second list.
If the page was drawn again meanwhile (another language) the block it was for is gone and nothing is put anywhere; if the ask fails, nothing is put in, the failed ask is forgotten, and the next
press asks again. A first visit that does not open the block asks for nothing and loads nothing.

**Answers.** `answer.js` gives the caption of each passage `data-source` and `data-passage`, and the same stamp goes into the caption as its
last line (a `figcaption` is the first or last child of its `figure`, so it cannot go after it). `app.js` `stampAnswers()` runs when the
question box's answer is drawn and after the chat's and the letter page's answer is added; it loads and asks for nothing until a passage is
on the page, shares the one ask of `/api/checks` with the plan, and takes the language when the stamp is written, because the page may be
drawn again while the checks come. A caption that has its stamp is left as it is.

**Counter sheet.** The sheet is a page of its own with no script, so its lines are written by the server. `extras/stamps.py` holds the four stamp lines in both languages and `stamp_for(status, source, passage)`, the choice of line, a twin of `stampFor` in `static/sources.js`: a node test (`extras/test_stamps.py`) runs both over the same 40 odd asks and fails if they differ, and it copies the Hindi out of `sources.js`, so there is one reviewed text. `app/mount.py` hands the counter sheet `checks.status`; the sheet route asks it once for each sheet it makes, after the request has passed every check, so a request turned away never asks, and if it raises the sheet is made without lines and the exception's type is logged. `render_sheet(result, lang, checks)` puts one `<p class="cite-checked" data-state="found|missing|hand">` last in each clause, after the quoted words, so it never comes between a clause and its own text. In `sheet.css` it is black and white only, a not-found line is bold in a dashed box so it survives a photocopy, and `break-before: avoid` keeps a line from starting a page. The day is the ISO date, and no third-party name is printed.

**Case copilot.** The copilot (`extras/copilot`) has a second tool, `source_freshness`, offered only when the host gives `build` the same `checks.status` (`app/mount.py` does, from `checks`): without it the instructions and the tool list are byte for byte what they were. The model sends nothing (the schema is an empty object, and anything it sends is ignored) and gets a fixed reply that says the app shows the days in its own words and that it must not say whether any rule, form or document is current, changed or unchanged, nor name a day. The call counts toward `COPILOT_MAX_TOOL_CALLS`. After the talk, once however often the model asked, the route reads `status()` and `freshness.report` writes the list: one line for each source the case result and the scenarios cite, first cited first, with the same `extras/stamps.py` lines in both languages and the ISO day, as on the counter sheet. A source's line is that of its weakest passage: a passage not found again makes it say so, and passages whose stamps differ, or that have none, give "No recent check on record". Whenever the tool ran, the model's words are dropped (`explanation` is `null`): whatever it said about the days, or about what is current, is not the app's to show, so a question that also asked about a rule change keeps its scenario and loses its summary. A failing `status()` is `copilot_failed`, and only the name of the exception's type is logged. The page (`<case-copilot>`) draws the list as text between the scenarios and the summary, with the limit of a check under it (the page's own reviewed `checks.limit`) and a heading that is one new Hindi line. The copilot makes no call to Olostep: it reads the memory the daily read fills.

**Docs.** README (what Olostep does here, what it costs), READINESS (what a stamp claims, the residual risks), DEPLOY (the switch,
the floor, delete the key or the switch to stop it), the privacy page (what leaves: a public file's address, once a day).

## Tests

Reader logic against the tool's own cases; verdicts (ok, differs, unread, error keeps the old reading); the allow-list (ICICI and RBI
never scraped); the credits floor and the per-run cap; stale readings dropped; the route's shape and `GET`-only; the hand record's
ids and dates; no key or address in a log line; the page strings in both languages with the Latin-word rule; browser scenes for the
stamps (plan and answers), the language switch, the closed `<details>` (touch target of 44 px, no link in it), the first screen's list of all 15 sources (asked for only when pressed, once, in the
page's language, nothing when the server has no checks or they are cut off), the warning at the top of an account (its day, its place after the Listen button, its language, not doubled, none
for an account whose words were found, none without checks or when they are cut off; `lostDay` as data) and the first-visit weight.
For the counter sheet: a sheet made with no lines is byte for byte what it was, the lines are all a sheet gains, at most one per clause, escaped like every other string, in the right language and
never naming a third party; the daily read is asked at each sheet and not for a request turned away; a failing read gives the plain sheet; the stylesheet rules; and, in a real browser, the page counts with every clause carrying the longest line.
For the case copilot: the tool is offered only with a status; the model is sent only the fixed reply; what it sends with the call is ignored; the call counts toward the cap; the list is made once from the status as it is and again for the next question; a failing status is a 500 that logs only a type name; the model's words are dropped whenever the tool ran, even when the list is empty; a list and a scenario in one question; the page accepts a list only with `explanation` null and each line a non-empty title with English and Hindi text; browser scenes for the list in both languages, beside a scenario, and with markup in a title shown as text.

## My calls (the author can overrule any)

- Only the SBI and HDFC files are read live (7 files). Per-run cap 40 credits, floor 1,000 credits, three readings at most, stale after 3 days.
- First run 90 s after a start, then every 24 h. A restart forgets memory and runs again, so the only bound on repeated restarts is the
  floor and the per-run cap (an earlier idea, at most 3 runs in 24 h per process, was not built: the process cannot remember it either).
- The stamp is per passage, not per file, so one changed clause does not cast doubt on unrelated lines.
- A `checks` flag in `/api/features` (changed from the first draft, which had none): the browser tests fail a page that asks for a
  route the server lacks, and a page should not ask for one anyway.
- The details element sits under the plan, not in the footer, so the first visit pays nothing for its entry point.
- A reply that Olostep says came from its cache counts as a failed read, because it may be older than today.
- A passage counts as missing only when none of the (up to three) readings had it; a file where nothing at all was found is a block
  page or an empty reply, so it gives no verdict instead of marking every line missing.

## Not decided, left open

- Whether a "reads differently" result should also notify the author (for now: one warning log line with source ids, no text).
- Whether to add the plain-download control to the job later (approach A), if a cloud host turns out not to be blocked.

## What building showed

- One live run on 3 Dec 2026 (the laptop's key, the real `Checks.run_once`): 7 files (1 SBI, 6 HDFC), 7 credits (1 each, whole numbers),
  50 seconds, no saved passage missing. The balance went from 5,195 to 5,188. Passages the reader does not judge: `sbi.i-b.2` and
  `hdfc.i-b.2` (tables it flattens), `sbi.i-e.1` and `hdfc.policy.3.i.b` (two it misreads although the text is unchanged).
  So a day costs about 7 credits when every first reading is good, and at most 21 in a run of three readings per file (the cap of 40
  stops a run before that matters).
- Limits that stay, and are in READINESS: a restart forgets the readings; the reader's conversion of a PDF varies from call to call;
  an "ok" shows only that the quoted sentences are still in the file; a source with one saved passage whose passage vanished gives no
  verdict (nothing at all found), not "not found"; Olostep may misread a file or be blocked by a bank; if Olostep started to answer
  from its cache, live stamps would disappear rather than say something untrue; the RBI amendment list's new titles are not read,
  so the "page" stamp claims only that the date and version matched.
- The counter sheet's lines, measured in Edge on 3 Dec 2026 by print to PDF: plain sheets 8, 2 and 4 pages in English and 8, 2 and 5 in Hindi (the first case has two accounts); with every clause carrying the
  longest line (not found, bold, boxed) 8, 2 and 5 in both languages. So a sheet is still 2 to 5 A4 pages per account, and only one sheet grew, by a page. A screen capture of both languages shows the lines and the
  not-found line standing out in black and white; the print has not been looked at on paper.
- The copilot's second tool, run once on the dev key with Claude Haiku 4.5 (seven questions, 3 Dec 2026, the daily read off): in the four questions about whether the rules or forms are current (English, Hinglish and Hindi) the model called `source_freshness` once, then wrote words that the route dropped, and the reply was the seven sources' lines (the SBI and HDFC ones "No recent check on record", the RBI one with its by-hand day). "What if there was a will?" called only `route`. A question with both a will and "are these rules current?" called both tools in one turn, and the reply held the scenario and the list with no summary. A question about the weather called neither (`answered: false`). The cost of a question is two model calls, as before.
- Mutation checks of the copilot work (66 mutants over the server, the wiring and the page): 63 caught on the first run. The three that were not: the reply's "listed" sentence was not pinned (a test now does), the model's words were not tested for being dropped when the list is empty (a test now does), and the list drawn after the summary instead of before it, which is equivalent because the page rejects a list beside the model's words.
- "Not found" is deliberately weaker than "reads differently now": it says the words were not found, that the file may have changed,
  and sends the reader to the branch. It never edits the corpus; a person reads the file first.
