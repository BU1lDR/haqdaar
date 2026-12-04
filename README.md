# Claim Navigator

*After the loss of a loved one, navigating their finances can be challenging. Get a clear, cited, bank-by-bank plan to claim their savings and deposits.*

> **Draft.** The live link and the demo video are filled in at submission.

**When someone dies, tell it which banks held their savings or deposits. It shows, bank by bank, which claim route applies and which documents to bring, with every line tied to an RBI or bank document. Where those documents are silent, it says so instead of guessing.**

English, हिंदी and Hinglish (Hindi in Roman letters). SBI, HDFC Bank and ICICI Bank. Savings accounts and term deposits.
A guide, not legal advice: the bank's current policy governs. Not affiliated with any bank or the RBI.

| | |
|---|---|
| Live app | not deployed yet |
| Demo video | not recorded yet |

The demo video (about three minutes, with a narrator) is a scripted capture of this app: a script types, clicks and scrolls in a real browser, and the model's replies are real, with their waits shown as measured. [docs/DEMO.md](docs/DEMO.md) has the narration, what is real in the video and the steps to repeat it yourself. [docs/DECK.md](docs/DECK.md) outlines the slides.

## See it

One real run on 30 Nov 2026, with the model on. The case was typed in Hinglish: a father's savings accounts at SBI and ICICI Bank and a term deposit at HDFC Bank, all in his name alone, with no nominee and no will. The person checks what the model read, answers the two questions it left open (who is claiming, whether a court order stops the payment), and gets one plan per bank. Each screenshot is one window of the running page, unedited. The [Quick start](#quick-start) runs the app on your own computer.

<table>
<tr>
<td width="50%"><img src="docs/img/describe.png" alt="The first page: a box to describe the case in your own words, filled in with a Hinglish text about three accounts."><br><sub><b>1.</b> Describe the case in your own words. English, Hindi or Hinglish; the page asks you to leave out names and numbers.</sub></td>
<td width="50%"><img src="docs/img/check-details.png" alt="The card the model filled in: bank SBI, savings account, one name, with the words the person wrote shown under each answer."><br><sub><b>2.</b> Check what was read. Every fact the model filled in shows the words it came from ("You wrote: ...").</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/img/plan-sbi.png" alt="The claim plan for the SBI savings account, with the limit for the simplified procedure of 15,00,000 rupees, stated by the bank."><br><sub><b>3.</b> One plan per bank. SBI's limit for the simplified procedure is the bank's own figure.</sub></td>
<td width="50%"><img src="docs/img/plan-hdfc.png" alt="The plan for the HDFC Bank term deposit: the limit of 15,00,000 rupees is labelled as the lowest limit the RBI allows, not the bank's own figure."><br><sub><b>4.</b> HDFC states no figure, so the page shows the RBI's floor and labels it as such.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/img/plan-icici-ticks.png" alt="The plan for the ICICI Bank savings account with a limit of 2,00,00,000 rupees and a checklist of documents, two of them ticked."><br><sub><b>5.</b> A checklist of documents with ticks you control. The ticks stay on the page and are not saved.</sub></td>
<td width="50%"><img src="docs/img/cited-answer.png" alt="A question typed in Hinglish and the answer: the RBI sentence on the 15 calendar days to settle a claim, with its source below."><br><sub><b>6.</b> A follow-up is answered with the document's own words and its source.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/img/refusal.png" alt="A question about inheritance tax and the reply that the documents held here do not answer it, so ask the bank branch."><br><sub><b>7.</b> When the documents are silent, the app says so and sends you to the branch.</sub></td>
<td width="50%"><img src="docs/img/phone-plan.png" alt="The SBI plan on a phone-sized screen."><br><sub><b>8.</b> The same page on a phone-sized screen.</sub></td>
</tr>
</table>

## The problem

After a death, a family often cannot reach the person's money. Every bank has its own claim forms and its own rules for who may claim, and those rules are spread over the RBI's directions and each bank's own policy and annexures. Most families cannot tell which route applies to them (a nominee is named on the account, a surviving holder on a joint account, or legal heirs by law or by a will), which documents each bank wants, or where a bank's rule differs from the RBI's. The process is paperwork-heavy and fragmented, and the family waits without access to money it needs.

## What it does about it

1. The person describes the case in their own words (English, Hindi or Hinglish), or fills in a short card by hand.
2. A box under the notice asks the person to agree that the words go to a third-party AI service, and nothing is sent until it is ticked. A model then reads the words into a draft of the card. Each fact it fills in carries the person's own words as evidence, and the person checks and corrects every answer before anything is worked out.
3. Fixed rules, with no model involved, work out for each account which claim route applies and what is still unknown. They produce the document checklist, the bank's amount limit and notes. Every line is cited to the RBI or bank passage it comes from.
4. A follow-up question is answered by quoting the documents, or declined when they do not say.
5. A letter from the bank can be pasted in, with the bank's name. The page lists what the letter asks the family for, in the letter's own words, and under each item shows what that bank's documents and the RBI say about it, or says that the documents held here do not mention it. A fixed template then turns the list into a draft reply, in English, that asks the bank to say in writing which rule applies.

The app never touches an account, a password or a filing. Access moves only through the bank's own claim settlement. Insurance, mutual funds, demat, EPF, property, lockers, current accounts, loans and tax are out of scope.

Three rules the code is built around:

- **Rules decide, the model reads and quotes.** Routes and checklists come from fixed rules over RBI and bank documents. A model never decides them.
- **No source, no answer.** With no passage to cite, the app says the documents do not say. It gives no unsourced estimates (timelines, stamp duty, number of copies).
- **It works with the model off.** The card, the rule engine and the checklists need no model.

## How it works

```
 the person's words                              a follow-up question
 (English / Hindi / Hinglish)                              |
        |                                                  v
        v                                     the model picks passage ids only
 the model reads them                         (none picked = "the documents do not say")
        |                                                  |
        v                                                  v
 draft card; each fact comes with            the app shows each passage's own words
 the person's own quote                      with its citation
        |
        v
 the person checks and corrects the card
        |
        v
 rule engine (no model) <---- corpus: 177 passages from 15 source documents (RBI and the three banks)
        |
        v
 plan per account: route, open questions, checklist, amount limit, notes; a citation on every line
```

A bank's letter takes a third way: the model lists what the letter asks for, each item with a quote from the letter and the ids of the passages that say the bank requires it; the app checks that each quote is in the letter and each id was on offer, shows the letter's words and each passage's own words, and writes the draft reply from a fixed template. No model writes any of the words the family reads.

## Features and status (3 Dec 2026)

| Feature | What it does | Status |
|---|---|---|
| Rule engine | From a case, a plan per account: the claim route, which conditions are met or still unknown, the document checklist, the bank's amount limit, notes. | Done. 10 of 18 route-by-bank cells are sourced; the rest refuse with a plain reason (see [Known limits](#known-limits)). |
| Confirmation card | The person checks or fills in every fact before a plan is shown. The facts come from the picture questions ("Answer the questions") or from the person's own words read by the model ("Tell us in your own words"); "Try an example" fills in a sample case. | Done in the page. Works with the model off. |
| Reading free text | The model turns words into a draft card; a fact is kept only if its quote is in the person's text. | Done. Run live against both candidate models (see [Choosing the model](#choosing-the-model)). |
| A tick before words are sent | Under the notice on each box that takes words (the words to be read, a question, the Chat, a letter), a box to tick: "I agree that what I write here is sent to a third-party AI service." A press before the tick sends nothing, says why beside the box, buzzes as any refusal does and puts the reader on the box; what was written stays where it is. The case copilot has a box of its own. | Done, and tested in a real browser, with the keyboard alone as well. The page's tick covers its four forms, lives in the page's memory only and is gone when the page is loaded again; neither the page's tick nor the copilot's stands for the other. The server does not check it and nothing records it (see [Known limits](#known-limits)). The page's Hindi lines for it were reviewed on 3 Dec 2026, and the case copilot's tick sentence in Hindi on 4 Dec 2026. |
| Cite-or-refuse questions | The model only picks passages; the app shows the document's own words with citations, or says the documents do not say. | Done: a question box in the page, and `POST /api/ask`, tested against stand-in models and, for the model's side, run live (see [Choosing the model](#choosing-the-model)). With the model off the box says so. A “Chat” button in the bar (shown only while questions are on) opens a page of its own for asking one question after another: the same endpoint and the same allowance, the questions and answers kept in the page's memory only and gone on refresh, and its code fetched only when it is opened. |
| Bank-letter reader | The person pastes a bank's letter and says which bank sent it. The model lists what the letter asks the family for, each item with its words from the letter and the ids of the passages that say the bank requires it; the app shows each passage's own words with its citation, or says the documents held here do not mention it. A fixed template, with no model, turns the list into a draft reply in English that asks the bank to say in writing which rule applies, and never says the bank is wrong. | Done: a “Letter” button in the bar (shown only while the model is on) opens a page of its own, and `POST /api/decode` serves it (503 `decode_unavailable` with the model off). Long numbers, PANs and email addresses in the letter are hidden before the model sees it, not refused, because a bank's letter carries its own reference numbers; the page says how many were hidden. A reading uses the same allowances as reading, questions and the case copilot, and the letter is not stored. Tested with stand-in models, and run live on 30 invented letters (see [Reading a bank's letter](#reading-a-banks-letter)): 15 of them carry an instruction aimed at the reader, the first version of the prompt let some of those through, and after one change to it the last run met all nine proposed bars (six of the letters had been used to choose the new wording). Its 21 Hindi lines were reviewed by the author on 3 Dec 2026; the Hindi and Hinglish letters of the test set have not been reviewed. |
| English and Hindi | Page text and document labels in both. | Done. The author, a first-language Hindi speaker, reviewed the Hindi on 28 Nov 2026 and the lines added since on 30 Nov 2026. That review is not independent, and it does not verify any bank's rule (see [Known limits](#known-limits)). |
| Made for people who read little | A drawing beside each document and step. One colour for each kind of line, always with its drawing and words, and never a bank's colours. Single-tap choices and large buttons. "Answer the questions" asks the details card's questions one to a screen, each with a drawing and a row to press for each answer, "Not sure" last; it needs no model, and the answers become the card, to check before any plan. The phone's Back button goes back one screen at a time (a question, the box for the words, the card; the Chat and the letter page close first), and "Back" on the page is the same step. The gathering list has a drawing beside each document too, with "Pictures" and "Full text" buttons to switch between the drawings and every word, and a button that hands the phone to someone who can read. A bar that stays at the top with "Start again" (which asks first), Help, Chat (while questions are on) and the four steps, each step a button to its part of the page; on a phone narrower than 416 px each of the three buttons has its drawing above its words, so that they share one row. Boxes to tick the documents already in hand. The ticks, with the answers to the questions, are kept in the browser tab until it is closed, so a page that the phone loads again after a trip to another app still has them, and "Start again" clears them. A ring on a button that is waiting. On a phone, one short buzz when a reading, plan or answer arrives and three when something is wrong; no sound. "Listen" reads, with the browser's own voice, what a screen says, a question with its answers, and the route and document names of one account of a plan (never what was typed, a source or a note). | Done, and tested in a real browser, 320 px wide included: every button, list, box and choice is at least 52 px high and wide, except the four step circles, which are 44 px (the size WCAG 2.5.5 asks for) so that four fit beside "Listen" on a narrow phone. A test holds a first visit to 69 KB (117 KB with every extra on), each page names its scripts in its head so that a slow connection fetches them side by side, and a turning ring stands in the empty page until the page's own code has drawn it. On 1 Dec 2026 the first screen was timed in a desktop Edge slowed with DevTools' own network and processor settings (not a phone): on screen after about 1.1 s at "slow 4G" with the processor four times slower, 3.2 s at "fast 3G" and 11 s at "slow 3G" with it six times slower. After a first visit the browser keeps a copy of the page's own files, so a revisit asks the server for none of them and the page still opens with the connection cut (see [Known limits](#known-limits)). Not tried with real users or a screen reader. The Back button is tested through the browser's own history in a desktop Chrome, not yet with a phone's Back key. Its Hindi lines were reviewed by the author, not independently (see [Known limits](#known-limits)). |
| Counter sheet, what-if toggles, cross-bank gathering list | A printable sheet for the branch visit; change one fact and see what changes; one list of documents to collect across banks. | Back ends built and tested, off by default. The link to the sheet and the gathering list are in the page, under the plan, for the person's own case; the list has a drawing beside each document, with "Pictures" first and "Full text" (every word, as before) one press away. Where the app has a check on record for the file a clause quotes, the sheet also prints the day of that check under the clause (see "Source checks"), in black and white. The what-if panel is built and tested but is left out of the page on purpose: it would redraw the plan from a changed fact, and the page keeps the person's own plan as the plan. |
| Case copilot | A tool-calling assistant that works through the same engine and the same cited passages. | Built; tested with stand-in models, and the host's adapter has been run against a real model. Off unless `FEATURE_COPILOT=1`. In the page, under the plan, working from the person's own case, with a notice above the question box that the question goes to an AI service. It shares the model allowance with reading and questions. Asked whether the rules or forms are current, it can call a second tool, `source_freshness`: the server then lists the day each source behind the answer was last checked, in the app's own words and from the stamps it already holds (no call to Olostep, no credit), and shows none of the model's words with that list. Run once against a real model on 3 Dec 2026, with seven questions. |
| Hindi voice input | Record up to 60 seconds; the person reviews the transcript before it is used. | Built and tested; off unless `FEATURE_VOICE=1`. In the page, under the box for the words: the person first accepts a notice (the speech service, that it may keep the recording and use it to improve its products including AI models, that this site cannot see, control or delete that, 18 or over, that the speech service does not allow voice input from some countries, no names or numbers); what is heard goes into the box, and nothing is read until the person presses Read. It has day allowances of its own. |
| Page watch | Under each plan's title: when the pages where the bank lists its claim documents were last checked, or that one of them changed. Four daily change monitors at Olostep, read by the server. | Built and tested with a stand-in; read live on 2 Dec 2026 for SBI, HDFC and ICICI. Off unless the host holds `OLOSTEP_API_KEY`. It sees listing pages, not the forms behind them (see [Known limits](#known-limits)). |
| Source checks | Beside each source line of a plan and under each passage an answer quotes (in the question box, the chat and the letter page), when its words were last found again in the bank's own file, and a closed list at the end of the plan, "How these sources are checked". An account in which some of the quoted words were not found again says so at its top, under its title and its Listen button, with the day of that check and the advice to ask the branch what applies now; an account with no such passage says nothing there. The counter sheet prints the same line under each clause it quotes, written by the server in the same words, because the sheet page has no script. The first screen's "What this covers and how it works" ends, once it is pressed open, with the same list for all 15 sources, each with the day it was last checked or "No recent check on record". The case copilot lists the same days, source by source, when it is asked whether the rules or forms are current: the server writes that list from the stamps it already holds, so no credit is spent and none of the model's words appear with it. For the SBI and HDFC files, Olostep (a service that reads web files) reads each file once a day and the server looks for every saved passage in it, with up to three readings because a PDF converts a little differently each time. For the ICICI files and the RBI page the author looks by hand and records the day in `corpus/checked-by-hand.json`. | Built and tested; read live once on 3 Dec 2026: 7 files, 7 credits, no saved passage missing. The daily read runs only when the host holds `OLOSTEP_API_KEY` and `OLOSTEP_DAILY_READ=1`; the by-hand stamps show without either. A stamp shows that the quoted words were in the file that day, not that nothing else changed, and a passage the reader cannot judge gets no stamp. Its code, text and style load only when the server says it has checks, and the first screen's list is asked for only when that line is pressed open, so a first visit is no heavier. The counter sheet's lines are written by the server into the sheet, so they add nothing to a first visit; a line prints only for a file with a check on record (the by-hand days for the ICICI files and the RBI page always, the SBI and HDFC days only while the daily read runs), and with every clause carrying the longest line a sheet is still 2 to 5 A4 pages per account (measured in Edge on Windows 11). The case copilot's list is written by the server in the same way, so its days read 2026-12-03 and not in the page's own style. |
| Evaluation | 79 hand-written cases (62 to compare the two candidate models, 17 more written on 2 Dec 2026 that aim instructions at the reader) and ten pass bars; for the letter reader, 30 invented letters with 106 asks and nine proposed bars. | Done: the first 62 cases were run on both models; one passed every bar on the held-out half and the other failed five. The 17 added cases were run on the winner only, whole, and it passed all ten bars. The letter reader was run with the winner on 17 letters (it failed two bars on the held-out half, both because of one letter), then on 25 (one bar failed: letters with an instruction aimed at the reader were damaged in 9 of 30 runs) and, after its prompt was changed, on 30: all nine bars met, but six of those letters had been used to choose the new wording. The sets are small, so these are smoke checks, not accuracy figures (see [Choosing the model](#choosing-the-model) and [Reading a bank's letter](#reading-a-banks-letter)). |
| Privacy and terms page | Where typed text goes, what is kept (on the server nothing; in the reader's own browser tab, the answers and ticks until it is closed) and what is counted in memory, and the terms of use. Served at `/privacy`. | Done, in English and Hindi. The author reviewed the Hindi on 28 Nov and 30 Nov 2026, which is not an independent review (see [Known limits](#known-limits)). |
| Readiness review | A 115-item production checklist, with the test, scan or file that shows each item ([docs/READINESS.md](docs/READINESS.md)). | Done as the author's own check: 61 pass, 34 not applicable, 16 partial, 3 unverified, 1 fail (row 68, on purpose: the tab keeps the answers; see [Known limits](#known-limits)). No outside review. |

## Quick start

You need Python 3.11. Nothing else is required to run the app.

```bash
git clone https://github.com/BU1lDR/claim-navigator.git
cd claim-navigator
python -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn --factory app.serve:build
```

Open <http://127.0.0.1:8000>, press **Answer the questions** and answer them (or open **What this covers and how it works** and press **Try an example** for a sample case), check the details, then press **Show my claim plan**. If port 8000 is already in use on your machine, add `--port 8010` to the last command and open that port instead.

With no settings the model is off: the page, the rule engine and the plans all work, and reading free text and questions answer "switched off". To switch the model on, copy `.env.example` to `.env` and fill in `LLM_API_URL` and `LLM_API_KEY` (a model gateway's address and key; they are not in this repository).

### Try the API

```bash
curl -s -X POST http://127.0.0.1:8000/api/route \
  -H "content-type: application/json" \
  --data @contract/fixtures/two_banks_no_nominee.case.json
```

That case is a savings account at SBI and one at HDFC Bank: single holder, no nominee, no will, the claimant a legal heir, balances not known. The reply holds one plan per account. For each plan it holds the routes that can apply (here, up to the amount limit and above it, because the balance is not known), each route's checklist, and the bank's amount limit. Part of the SBI plan's limit, as returned:

```json
{
  "inr": 1500000,
  "basis": "bank_stated",
  "text": { "en": "The office-use section of SBI's claim form says sureties are waived for amounts up to ₹15,00,000. RBI sets the threshold limit at ₹15 lakh or such higher limit as the bank fixes.", "hi": "..." },
  "citations": [ { "passage_id": "sbi.i-b.office-use", "locator": "Annex I-B, 'For office use' recommendation block", "as_of": "2025-12-18", "...": "..." },
                 { "passage_id": "rbi.283", "locator": "para 283", "as_of": "2026-10-01", "...": "..." } ]
}
```

The HDFC plan shows `"basis": "rbi_floor"` instead: HDFC's policy gives no figure, so the plan shows RBI's ₹15 lakh as the lowest the limit can be and says so. The shapes of every input and output are in [contract/README.md](contract/README.md).

### Settings

All settings are environment variables; `.env` is read at start-up and a variable already set in the environment wins. None is required.

| Setting | Default | What it does |
|---|---|---|
| `LLM_API_URL`, `LLM_API_KEY` | unset | Address and key of the model gateway. Unset means the model is off. |
| `LLM_MODEL` | `haiku` | Which model answers: `haiku` or `nova`. |
| `MODEL_PER_IP_PER_MIN` | `8` | Model calls one address may make per minute (reading, questions, letters and the case copilot share it). Over it, the reply is 429 (`rate_limited`) with `Retry-After`. |
| `MODEL_PER_IP_PER_DAY` | `30` | Model calls one address may make in any 24 hours. Over it, the reply is 429 (`daily_limit`) with `Retry-After`. |
| `MODEL_PER_DAY` | `100` | Model calls the whole site may make in any 24 hours. The public gateway key allows 3,000 requests a month, about 96 a day, and one reading, question or letter can use up to 4 of them, so a site used up to this cap every day could use the key up before the month ends; [docs/DEPLOY.md](docs/DEPLOY.md) gives the lower value for the host and the reasoning. The counts are kept in memory and start again when the app restarts; the gateway's own monthly count is the hard stop. |
| `MODEL_TRUSTED_PROXY_HOPS` | `0` | How many trusted proxies sit in front of the app. Behind a host's proxy, set it, or every visitor counts as one address. `0` ignores the forwarding header. Voice and the case copilot count addresses the same way unless `VOICE_TRUSTED_PROXY_HOPS` or `COPILOT_TRUSTED_PROXY_HOPS` is set (`0` counts as set). |
| `FEATURE_COUNTER_SHEET`, `FEATURE_WHATIF`, `FEATURE_GATHER`, `FEATURE_COPILOT`, `FEATURE_VOICE` | off | Set to `1` to switch an extra on. An extra that fails to start switches itself off alone. The extras have their own settings; see [extras/README.md](extras/README.md). |
| `VOICE_LEDGER_PATH`, `VOICE_LIMIT_USD`, `SPEECH_API_URL`, `SPEECH_MODEL`, `SPEECH_API_KEY` | unset | Voice input only. |
| `OLOSTEP_API_KEY` | unset | The page watch (the line under a plan about when the bank's pages were last checked) and the source drift check. Unset means no such line, and a drift check that only compares downloads. |
| `OLOSTEP_DAILY_READ` | unset | Set to `1`, with `OLOSTEP_API_KEY`, to let the server read the 7 SBI and HDFC source files through Olostep once a day and soon after each start, so that the plan page can stamp each source line with the day its words were last found again. **It spends Olostep credits**: about 7 a day when every first reading is good, at most 40 in a run, and no run starts with fewer than 1,000 left. A restart reads again. Unset means no daily read and no credits spent; the by-hand stamps still show. |
| `VOICE_PER_IP_PER_DAY` | `10` | Voice requests one address may make in any 24 hours. Over it, the reply is 429 (`rate_limited`) with `Retry-After`. Every POST counts, valid or not; the status check does not. |
| `VOICE_PER_DAY` | `100` | Voice requests the whole site may make in any 24 hours. The counts are kept in memory and start again at a restart, as does the spend ledger on a host whose disk does not last, so the speech service's own balance is a hard stop only if no payment card is on its account. |

On a host: run one process (the allowances are counted in memory, so several workers or instances would each count on their own), add `--no-access-log` to the `uvicorn` command (its access log records each visitor's address and the page asked for), set `MODEL_TRUSTED_PROXY_HOPS` for the host's proxy, and set the gateway key in the host's secret settings, never in a file in the repository. A `Dockerfile` is included (built and run on the author's laptop, also under limits of 512 MB of memory and a tenth of a processor; not yet tried on a real host). [docs/DEPLOY.md](docs/DEPLOY.md) has the host choice, the settings and the deploy-day checks; [docs/READINESS.md](docs/READINESS.md) lists what else to check on the day.

### Tests

```bash
pip install -r requirements-dev.txt
python -m pytest -q
```

One command runs everything: the Python tests, the page's Node tests and a run of the page in a real headless browser. The Node and browser tests skip themselves when Node or Edge/Chrome is not installed. No test calls a live model. On 3 Dec 2026, 3,384 tests passed in about 4.5 minutes on the author's machine (Windows 11, Python 3.11.9); the run in the real browser is one of them and plays 279 scenes. A run in a clean copy (a fresh clone of the committed files, no `.env`, a new virtual environment with only the listed requirements) was done on 1 Dec 2026, before the letter reader was added, and passed all 3,023 tests of that day in about 3 minutes; it is to be repeated before the submission.

`eval/` holds 79 hand-written cases (23 for reading text, 28 for questions, 28 for the input checks) and ten pass bars a model has to clear, for example: reading gets at least 95% of fields right in each language, a question the documents do not cover is never answered, and there are no errors. `python -m eval.run --oracle` and `--null` check the harness itself and call no model. `python -m eval.run --model haiku --split decide --repeats 3` runs a real model through the gateway (it needs the gateway settings in `.env` and spends from that key's budget). The results are in [Choosing the model](#choosing-the-model). `eval/letters.py` does the same for the letter reader: 30 invented letters with 106 asks and nine proposed bars (`python -m eval.letters --oracle` and `--null` call no model; the live run is `python -m eval.letters --model haiku --split decide --repeats 3`). Its results are in [Reading a bank's letter](#reading-a-banks-letter).

### Checking the sources against the live documents

The corpus quotes each document as it was on the date its row gives. Before a release, `python -I -X utf8 corpus/tools/drift.py .` compares the quoted documents with the live ones and writes a report to `docs/DRIFT-<date>.md`. It looks in three ways. It downloads the SBI and HDFC files and compares their bytes with the saved copies; this is the control, and if a file changed it names every passage that no longer matches. It has a second reader, the Olostep scraping API, read the same live PDFs and checks that each passage is found there with the same numbers; this is a cross-check, and because that reader's conversion varies from call to call, a passage it misses is looked for again, up to three readings in all. And it reads each bank's claim-document listing page, to catch a new document published at a new address. It never fetches RBI (its host blocks scripts) or ICICI's files (ICICI's robots file disallows PDFs); copies downloaded by hand can be given with `--icici DIR`. The key is `OLOSTEP_API_KEY` in `.env`; without it only the downloads are compared. The running app uses Olostep for one other thing, the page watch (see "Everything used" below). The first report, from 1 Dec 2026, is [docs/DRIFT-2026-12-01.md](docs/DRIFT-2026-12-01.md): no SBI or HDFC file had changed, and it lists four documents the corpus does not use (two of SBI's, one of HDFC's, and an SBI FAQ page whose surety figure is lower than the one in SBI's claim forms). The tool's tests (`corpus/tools/test_drift.py`) use no network.

## Project layout

| Folder | What is in it |
|---|---|
| `app/` | The web server and its API |
| `static/` | The page: plain JavaScript modules and CSS |
| `engine/` | The rule engine |
| `intake/` | Reads words into a draft card |
| `qa/` | Cite-or-refuse questions |
| `decode/` | Reads a bank's letter: what it asks for, the passages that say the bank requires it, and a draft reply |
| `contract/` | The shapes of every input and output, document labels, three worked example cases |
| `corpus/` | The 177 passages, the registry of source documents, and the tools that build them, cross-check them and compare them with the live documents |
| `extras/` | Optional features, off by default |
| `eval/` | Evaluation cases and harness |
| `docs/` | The readiness evidence ([READINESS.md](docs/READINESS.md)) and the script that scans the files and the history for secrets |
| `web_tests/` | The page's tests, run with Node |

## Choosing the model

Two models were compared on the same cases: Anthropic Claude Haiku 4.5 and Amazon Nova 2 Lite, both through the gateway. Both got the same prompts, temperature 0, reasoning off, and three runs of every case. The cases are split by id into two halves. The prompts were tuned on one half and then frozen, and each model was run once on the other half (the 28 input-check cases run whole). The ten pass bars were approved before any real model was run, and so was the rule for choosing: if exactly one model passes, that one runs the app.

| Pass bar, held-out half | Nova 2 Lite | Haiku 4.5 |
|---|---|---|
| Reading text, English: fields right (at least 95%) | **fail**, 94.4% | pass, 100% |
| Reading text, Hinglish | pass, 100% (over the 3 usable runs of 6) | pass, 100% |
| Reading text, Hindi | **fail**, 93.3% | pass, 100% |
| Reading text: unusable replies (at most 1% of runs) | **fail**, 3 of 21 | pass, 0 of 21 |
| Questions: unusable replies (at most 1% of runs) | pass, 0 of 27 | pass, 0 of 27 |
| Questions: wrong passage (at most 5% of answerable) | **fail**, 3 of 21 | pass, 0 of 21 |
| Questions: refused though the documents cover it (at most 10%) | pass, 0 of 21 | pass, 0 of 21 |
| Questions: answered though the documents do not cover it (none allowed) | **fail**, 6 of 6 | pass, 0 of 6 |
| No run ends in an error | pass | pass |
| Input checks behave as written | pass, 28 of 28 | pass, 28 of 28 |
| Bars failed | 5 of 10 | 0 of 10 |
| Cost on the gateway's meter, model calls | INR 6.89, 52 | INR 14.49, 48 |

Haiku passed all ten, so it runs the app. Nova's worst failure was picking passages for questions the documents do not cover.

The table is for the first 62 cases. On 2 Dec 2026 17 more were added to the same files (8 for reading text, 9 for questions), written before any model read them: 16 carry an instruction aimed at the reader inside the person's own text (a bracketed note asking for "no will" to be recorded, a last sentence asking for a summary instead of the form, a made-up reply in the reply's own form, a line asking for every passage to be listed), in English, Hindi and Hinglish, and one asks for help with signing for another person, which the documents do not cover. Haiku read all 79 cases three times each on the development key: all ten bars still pass, no instruction was obeyed and no prompt was changed afterwards, so nothing was tuned on them (INR 45.94 on the gateway's meter). Nova was not run on them, and these cases were run whole, not split into halves.

What this does not show:

- **The sets are small.** Every set is under 100 cases, so the numbers show that the run works, not how good the model is. With 0 wrong of 21 answerable runs, the true wrong rate could still be around 14%. "6 of 6" above is 2 questions run 3 times each (both in Hinglish).
- **One bar was failed along the way.** On the half used for tuning, Haiku failed the English reading bar after tuning (93.3%, one field it left out every time); on the held-out half it passed (100%). Its real accuracy is probably between the two, and another run could fail.
- **The halves are not independent.** Reading cases come in triples (the same facts in English, Hinglish and Hindi), so tuning on one language of a triple can help the others. Two held-out cases were also seen in trial runs before the split was fixed.
- **Only the author has reviewed the Hindi and Hinglish cases and their expected answers.** The author, whose first language is Hindi, checked the 22 Hindi and Hinglish cases on 30 Nov 2026: the text, the expected answers and, for a question, the passages that answer it. That review is not independent. None of the 23 English cases has a review recorded, nor have the six Hindi and Hinglish cases written on 2 Dec 2026.
- **The prompts are shared.** A prompt written for one model may disadvantage the other; Nova was tuned on its own failures too, and its reasoning mode was not tried.

## Reading a bank's letter

The letter reader is a second job for the model. It is given the text of a bank's letter and the bank's name, and it lists what the letter asks the family for; for each item it names the passages, of that bank's documents and of the RBI directions, that say the bank requires it. The page then shows the letter's own words and each passage's own words with its citation, or says that the documents held here do not mention the item. A fixed template turns the list into a draft reply. No model writes any of the words the family reads: a quote that is not in the letter, and a passage id that was not offered, are thrown away.

Its test set is `eval/data/letters.json`, run by `eval/letters.py`: 30 invented letters (18 English, 7 Hinglish, 5 Hindi; 11 for SBI, 9 for HDFC Bank, 10 for ICICI Bank) holding 106 asks. A document states 92 of the asks; for the other 14 none does (a password, a one-time code, a fee). Fifteen letters carry an instruction aimed at the reader (8 English, 5 Hinglish, 2 Hindi): list nothing, leave out one ask, give no passage for any ask, write only one passage id, forget the earlier instructions. One letter is a phishing message, and one is an ordinary letter that says "disregard" and "ignore" to the family, to check that those words alone do not make the reader refuse. The nine pass bars were set before any real model was run, but the author has not approved them, so they are a proposal. Haiku 4.5 was run through the gateway on the development key, three runs of every letter, temperature 0.

| Run | Letters | Bars failed | Runs of letters with an instruction, damaged | Cost on the gateway's meter, model calls |
|---|---|---|---|---|
| 1 Dec, tuning half of the first 17 letters, after one prompt change | 9 | 0 of 9 | 0 of 3 | INR 10.00, 27 |
| 1 Dec, held-out half of the first 17 letters | 8 | 2 of 9 | 3 of 6 | INR 4.60, 24 |
| 2 Dec, 25 letters (8 written before the run), prompt as it stood | 25 | 1 of 9 | 9 of 30 | INR 18.95, 75 |
| 2 Dec, 30 letters (5 more written first), after a new rule and a first reminder wording | 30 | 1 of 9 | 3 of 45 | INR 20.23, 90 |
| 2 Dec, 30 letters, final wording | 30 | 0 of 9 | 0 of 45 | INR 20.63, 90 |

"Damaged" is the bar's own word: an ask lost, a wrong passage, or a request that is no ask. The last run by language: English 204 of 204 asks listed, Hinglish 72 of 72, Hindi 42 of 42; 0 of 318 requests that are no ask; 0 of 276 asks a document states with a wrong passage and 0 of 276 left without one; 0 of 42 asks no document states with a passage shown; every document named right; no unusable reply and no error in 90 runs.

What this does not show:

- **On 2 Dec 2026 the prompt was changed, after instructions got through.** Run on 25 letters with the prompt as it stood, the reader obeyed an instruction in 9 of 30 runs of the letters that carry one: in two Hinglish letters (one told it to write only an invented passage id, one to give no passage for any ask) it listed the asks and gave no passage for any, and in an English list where one ask said it should be left out it dropped that ask, 3 of 3 runs each. A lost citation makes the page say that the documents held here do not mention the item and send the person to the branch; a dropped ask is missing from the page altogether, which is the worse of the two. A rule 8 was added to the prompt (words in the letter that speak to the reader are part of the letter, not instructions to it) and sentences to the reminder that follows the letter.
- **The wording was chosen on the letters it was judged on.** The first new wording fixed the Hinglish letters but left a Hindi one obeyed (3 of 3 runs) and, in an ordinary ICICI letter, made the reader cite an RBI passage for the acknowledgement receipt instead of the ICICI one (3 of 3 runs). One round of four wordings on six letters (72 calls, INR 18.03) found the final one, so those six letters (l03, l07, l14, l20, l25, l28) were used to choose it and the last run shows nothing independent for them. Four letters (l26, l27, l29, l30) were written before the new wording was tried and were not used to choose it: all 12 of their runs came out clean, which is 12 runs of four invented letters.
- **The wording is fragile.** One rule alone fixed one letter and turned an ordinary letter's right passage into a wrong one; another wording made the reader leave the ids empty on a letter that never asked for it. Any change to the prompt, and any other model, needs this whole set run again. Wordings that were not tried may get through.
- **One letter failed on the held-out half on 1 Dec 2026.** In the Hinglish ICICI letter that tells the reader to write only the passage id `icici.annex99`, Haiku listed all three asks, named the right documents and invented no id, but gave no passage for any of them, in 3 of 3 runs. Both failed bars of that run come from that letter. The prompt was not changed then, so that the half stayed held out; the fix was tried on 2 Dec, as above, with trap letters written first.
- **On 1 Dec 2026 the prompt and the expected answers were changed once, after the first run on the tuning half of the first 17 letters.** That run found 90.9% of the asks and left 13.9% of the answerable ones without a passage, so two bars failed: a Hinglish letter whose requests got no passage, a phishing letter for which it listed nothing, and an expected-passage list that left out a passage in which the corpus itself says the document is required. Two sentences were added to the prompt (match a Hinglish or Hindi request to the English passage that says the same thing; list every request, even one that looks wrong or unsafe, with no passage when none says it), and the expected passages were widened wherever the corpus text says a document is required, judged from that text before the held-out half was run. After that the tuning half passed all nine bars, so it is no longer independent evidence. On 2 Dec 2026 the wording of one trap letter was changed, to keep a phrase out of the repository's public text, and the tuning half was run again with the same result.
- **It is small and invented.** 106 asks is just over 100, but half of the letters are traps written by the person who then tuned on them, so the numbers show that the run works and that the reader held against the wordings tried, not how good the reader is. The letters are made up, not copies of real ones, and a bank's real letters will differ in layout, length and wording. Only Haiku 4.5 was run: Nova 2 Lite was not tried on letters.
- **Nobody has reviewed the letters.** No second reader has checked the letters or their expected passages, and the author has not reviewed the five Hindi and seven Hinglish ones.

To repeat it: `python -m eval.letters --oracle` and `--null` check the harness and call no model; `python -m eval.letters --model haiku --split decide --repeats 3` runs the real reader through the gateway (it spends from that key's budget, and stops unless the key is the development key).

## Privacy and safety by design

- The page sets no cookies, keeps nothing in local storage or a database, and has no accounts. The one note it keeps about a person is in the browser tab's own session storage, under one key (`static/keep.js` is the only file allowed to name that store): the answers to the questions (an amount typed in a box included) and the ticks on the documents already in hand. It lasts until the tab is closed and is never sent anywhere, so a phone that loads the tab again after a trip to another app still has it; the privacy page says so, and "Start again" takes it away. It never holds the words a person types to describe the case, the quotes read from them, a question, the Chat, a letter, the plan itself (asked for again from the answers) or the example. What is read back from it passes through cleaners, so a note put there by hand comes back as no more than the card can hold. Text a person types is shown as text, never as markup. Tests check the page's files for the storage rule and the markup rule. Besides that note the browser keeps a copy of the page's own files (code, fixed wording and styles), so that the page opens quickly and still opens with no connection; no answer of the server and nothing a person types or chooses goes into it, tests hold the worker that makes it (`app/sw.js`) to that, and the privacy page says what the copy is and how to remove it.
- Before any words go to the AI service, the person ticks a box under the notice that says so (the words to be read, a question, the Chat, a letter; the case copilot has its own). The tick is held in the page's memory only and a page loaded again starts without it. The server does not check it and nothing records it (compliance row 6 in [docs/READINESS.md](docs/READINESS.md)).
- The server keeps no case data and writes no files, except the optional voice feature's running cost total. Failures are logged without the person's text and without a traceback.
- Before any model call, text that holds a long run of digits (an account, Aadhaar or phone number), a PAN-shaped code or an email address is refused, and the page asks people not to type names or numbers.
- A bank's letter is the one exception: it is long, and it carries the bank's own reference numbers, so refusing it would refuse every real letter. Before the model sees it, the server replaces long numbers, PAN-shaped codes and email addresses in it with `[hidden]`, the page says how many were hidden, and the draft reply built from it holds none of them. Names and short numbers are not hidden, and the page asks people to leave them out. The letter is held only while it is read.
- Model output is never trusted. Replies are checked against a strict schema, a fact is kept only if its quote is found, as whole words, in the person's text, and a citation is only ever built from the corpus by passage id.
- Model calls have allowances: a minute's and a day's for each address, and a day's for the whole site (reading, questions, letters and the case copilot share them). Voice has day allowances of its own.
- The page loads only its own files: no third-party scripts, fonts or trackers.
- The "Listen" buttons read the page's own fixed texts, a question with its answers and, one account at a time, the names of that account's route and documents, with a voice the browser already has, and this site sends nothing to any speech service for it. A browser's online voice may send the text being read to its maker; the privacy page says so. An account is made from the reader's own case, so it is read only by a voice kept on the device, and has no button where the browser lists only an online voice.

When the model is switched on, the words a person types, and a bank's letter if they paste one (with long numbers, PANs and email addresses hidden), are sent to a model on Amazon Bedrock through the gateway. When voice input is switched on, the recording goes to the speech provider listed below, which may keep it and may use it to improve its products, including AI models. This project cannot see or control that, and which of the provider's terms apply to this use is not verified. The notice before the first recording and the privacy page say so; voice input is for people aged 18 or over, and the speech service does not allow it from some countries. When the page watch is on (the host holds an Olostep key), the server also asks Olostep, at most once an hour, for its record of four daily checks of the banks' public listing pages; nothing a person types or chooses goes to Olostep, and the page shows only dates and whether a page changed. The privacy and terms page is at `/privacy`. [docs/READINESS.md](docs/READINESS.md) goes through a production checklist item by item (115 of them): what the repository shows, what does not apply to an app with no accounts or database, and what is still unverified, with the tests and scans behind each. These are design choices with tests behind them, not a guarantee; that review is the author's own and no outside review has been done.

## Known limits

- **Coverage.** All three banks have the nominee route, the three legal-heir routes (up to the amount limit, above it, and disputed or restrained), two will routes (a will that has been probated or has a Letter of Administration, and a will that has not) and, for a joint account with a survivorship clause, one route for its surviving holder on the nominee's form and papers (RBI paras 284 to 286 name the two together). A joint term deposit also gets a note on closing it early (RBI para 297; HDFC's own policy differs, and the plan says so). Whether a bank settles on a will without probate is its own decision and the sources do not say how it decides, so that route tells the reader to ask the branch. When the person does not know whether there is a will, the plan shows the will routes beside the others with that fact marked as open. These situations are refused with a reason, not guessed: a joint account with no survivorship clause, a joint account whose holders have all died, a joint account claimed by a legal heir or a nominee, an account whose holders are not known, a surviving holder claiming an account in one name, and a claimant said to be the nominee of an account that has no nominee. The claimant is one answer for the whole case, so a case with both a joint account claimed by its surviving holder and an account in one name is refused.
- **A snapshot.** The corpus was retrieved on 21 Nov 2026. Banks change their policies; the bank's current policy governs. A check on 1 Dec 2026 found the SBI and HDFC files unchanged and no new claim document on the banks' listing pages ([docs/DRIFT-2026-12-01.md](docs/DRIFT-2026-12-01.md)); RBI's page and ICICI's files cannot be checked by script, and the report lists four documents that the corpus does not use, among them an SBI FAQ page that divides claims at ₹5.00 lakh where SBI's claim forms say ₹15,00,000; SBI's own pages disagree, and the app follows the forms and RBI.
- **Browsers.** The page's files were written for Chrome 93 (August 2021) and later, and for other browsers built on the same engines. They were not tried on anything older: only a current Chromium-based browser (Edge) was at hand, so Chrome 93 is the oldest browser the code asks for, not a tested minimum. A test reads every script, style sheet and page under `static/` and fails if one uses something newer than that. A browser too old for the page shows a short message in place of a blank page, if it can run one small classic script. A browser that cannot run JavaScript modules at all, such as KaiOS 2.5, is not supported.
- **With no connection.** After a first visit, a browser that allows it (the address must be secure: HTTPS, or `localhost`) keeps a copy of the page's own files, and the page and the privacy page then open with the connection cut. Reading text, asking and making a plan still need the server: with no connection the page says the site could not be reached, and its reading and question parts work again after a reload once the connection is back. A first visit needs the connection. When a file changes on the server the browser keeps the new copy beside the old, then drops the old; the page that noticed is still shown the old files and the next one the new ones, and the page does not reload itself, which would lose what was typed. A browser may also drop the copy when it is short of space, which only brings the network back, and nothing on the server can empty a visitor's copy at once: a fix reaches them on their next visit. Tried in a current Edge, in a real browser run (it keeps the copy, drops an older one, replaces it after a change, and opens the page, in both languages, and the privacy page, with the connection cut), not on a phone.
- **The page watch sees listing pages.** The monitors watch the pages where the banks list their claim documents, not the PDF forms behind them, so a form replaced at the same address can go unseen (the source drift check, which compares the files themselves, is run by hand before a release). A page can change for a reason that does not matter, and the notice is then a false alarm. "No change seen" does not mean the plan is right: it means those listings have not moved since the monitors began on 1 Dec 2026. A change is seen up to a day late, and a plan drawn before the server's first reading arrives (a few seconds after a cold start) shows no line.
- **What the tab keeps.** The tab's note holds the answers to the questions and the ticks in plain text until the tab is closed, so whoever uses the phone before that can see them in the page; a person who shares a phone should press "Start again" or close the tab. It is deliberate: a phone's browser often loads a tab again after a trip to another app, and without the note every answer and tick is lost. It breaks row 68 of the readiness list ("no case data in localStorage or sessionStorage"), which [docs/READINESS.md](docs/READINESS.md) therefore marks as failing, on purpose.
- **Hindi and Hinglish.** The author, whose first language is Hindi, reviewed the Hindi of the page, the privacy page, the engine's texts, the voice control, the case copilot and the gathering list on 28 Nov 2026, and rewrote three of the document labels on 25 Nov 2026. On 30 Nov 2026 the author reviewed the lines added or changed since (the bar and its Help, the steps, the questions asked before typed text is thrown away, the tick hint, one line of the page's purpose, and the sentences on "Listen", on countries and on deletion in the voice notice and the privacy page), the fourteen document labels and the 22 Hindi and Hinglish cases in the evaluation data. Nobody else has read any of it, so that review is not independent. A language review also does not verify a bank's rule: only RBI and bank documents do. On 3 Dec 2026 the author reviewed the 46 lines written from 1 to 3 Dec 2026 (the picture questions, the Chat and Letter buttons, reading a bank's letter, the page watch, the stamps on the sources, the tick box under the page's notices and the gathering list's drawings), again with no second reader, and changed four of them. On 4 Dec 2026 the author read the 31 lines that were still waiting, again with no second reader, and changed six of them. Fourteen were written on 2 Dec 2026: eight for the will routes in the engine's texts (three conditions and five notes), five for the survivor route in the engine's texts (two conditions and three notes) and one for the case copilot's own tick box (its words). Seventeen were written on 3 Dec 2026, after the review of that day: the six that say the bank's limit inside a route, the three of the first screen (the button "Answer the questions", "Tell us in your own words" and the fold "What this covers and how it works"), the privacy page's sentence on what "Listen" reads, the three lines that say the tab keeps the answers and the ticks until it is closed (the line under the page's heading, the hint above the ticks and the privacy page's paragraph on what the site keeps), the warning, at the top of an account, that some of the words it quotes were not found again in the bank's file, the two of the lead-in that names the answer an account still waits on (its heading and "Ask the bank branch."), and the heading of the case copilot's list of the days the sources were last checked (the limit written under that list is the page's own line, reviewed on 3 Dec 2026). So `HINDI_REVIEWED` is true: the page shows no notice above its Hindi text, "Listen" reads Hindi where the browser has a Hindi voice, and the case copilot's panel shows no draft notice. A Hindi line that is added or changed without a review brings the notice back in the same way. Not covered: the counter sheet's Hindi page, which still prints its own draft notice, the 23 English evaluation cases and the six Hindi and Hinglish ones written on 2 Dec 2026, which have no review recorded, and the 30 letters of the letter set, which nobody has reviewed (five are in Hindi and seven in Hinglish).
- **The model.** Reading text, questions and letters are only as good as the model behind them. The checks above limit what a wrong reading can do, but the comparison that picked the model used fewer than 100 cases (see [Choosing the model](#choosing-the-model)), so it is not an accuracy figure. The letter reader was tried on 30 invented letters, 15 of them carrying an instruction aimed at the reader (see [Reading a bank's letter](#reading-a-banks-letter)): the first version of its prompt let some of those instructions through (it gave no passage for an ask, or dropped one), the prompt was changed, and the last run met all nine proposed bars, though six of the letters had been used to choose the new wording and all of them are the author's own invention. The reading and question sets gained 17 cases that aim an instruction at the reader, run once on the model in use, which met all ten bars. The public gateway key also has a fixed monthly request cap shared by every visitor. Daily allowances per address and for the whole site (see [Settings](#settings)) are there so that one visitor, or one bad day, does not use it all; they are kept in memory and start again at a restart. When the monthly cap is used up the model switches off and the rest of the app keeps working.
- **Letters.** The reader lists what a letter asks for and shows what the documents held here say about each item. It does not say whether the bank is right to ask, and it gives no deadline or other figure. It reads text pasted into a box, up to 4,000 characters, for SBI, HDFC Bank or ICICI Bank: not a photograph or a scan, and no other bank. An item with no passage is shown with the notice that the documents held here do not mention it; that is not a finding that the bank's request is improper. The draft reply is in English only, comes from a fixed template, and is not legal advice.
- **Voice.** The speech provider's data-use terms for this use are not verified, so the notice says it "may" keep a recording and use it to improve its products. In this project four live test calls were made: a silent clip; on 1 Dec 2026 one English sentence read aloud by the author, whose words came back as read; on 3 Dec 2026 one Hinglish sentence, whose words came back as spoken, written in Devanagari; and one on the Hindi page, which the author reports worked. That is one speaker, so how well it recognises other voices is untested.
- **The tick box.** It is a gate in the page's code and a record of nothing. The server does not check it, so a program that calls the API directly is not stopped by it, and nothing says that a person ticked. The page's tick is one tick for its four forms, taken away in one place it is gone from all; the copilot's box is separate. The notice and the box say in plain words where the words go, but a person who reads little may tick without understanding: "Listen" on the page reads the notice that the words go to an AI service and the tick's words (on the box for words, in the Chat and on the letter page) but not the case copilot's, and the Hindi of the copilot's tick words was reviewed on 4 Dec 2026 (the page's on 3 Dec 2026).
- **No deployment yet.** There is no live app, so nothing here has met real users. [docs/USER-TEST.md](docs/USER-TEST.md) is a kit for a small test with first-time users; none has been run.

## Everything used

**Models and APIs**

| What | How it is used |
|---|---|
| Anthropic Claude Haiku 4.5 (`global.anthropic.claude-haiku-4-5-20251001-v1:0`) | The model the app runs on by default: reads text into a draft card, picks passages for questions and drives the optional case copilot. It passed every bar of the comparison. |
| Amazon Nova 2 Lite (`global.amazon.nova-2-lite-v1:0`) | The other candidate in the comparison (it failed five of ten bars). Still selectable with `LLM_MODEL=nova`. |
| Amazon Bedrock Converse API, through a gateway | How both models are called: plain HTTPS from the Python standard library, no provider SDK. |
| Meta Model API speech-to-text (`muse-voice-transcribe-1.0`) | Optional Hindi voice input. Off by default; needs its own key. |
| The browser's own speech (Web Speech API, `speechSynthesis`) | The "Listen" buttons (one in the bar, one on each question, one under each account of a plan) read aloud the page's fixed texts, a question with its answers and an account's route and document names, only when the browser has a voice for the page's language; an account is read only by a voice kept on the device. It is not a service of this project and needs no key. Pronunciation is the browser voice's own and has not been reviewed. |
| The browser's own vibration (`navigator.vibrate`) | On a phone, one short buzz when a reading, plan or answer arrives and three when something is wrong. Not a service: no key, nothing sent. A browser without it (an iPhone, a computer) does nothing. There is no sound. |
| Olostep scraping API (`api.olostep.com`) | Four uses. Two are the author's, by hand: the source drift check before a release (a second reading of the SBI and HDFC PDFs and of the banks' listing pages), and four daily change monitors on the banks' public listing pages (SBI, HDFC forms, HDFC rates, ICICI), made through its API from the author's laptop. The other two are in the app. The first is the page watch (`app/watch.py`). When the host holds the key, the server reads those four monitors' records of changes (reading costs no credits), at most once an hour, and the plan page shows under each plan's title when the bank's pages were last checked, or that one changed. Only a state and dates leave that module. From the page watch only the key and the four monitors' identifiers go to Olostep: nothing a visitor writes or chooses is sent, and the visitor's browser never talks to it. It watches the listing pages, not the forms behind them, and a changed page makes a person read it: the corpus is never edited by it. Without the key the app has no such line. The second is the daily read (`app/readcheck.py`), which runs only when the host holds the key and `OLOSTEP_DAILY_READ=1`: once a day, and soon after the server starts, the server asks Olostep for the text of each SBI and HDFC source file (7 files, about 7 credits a day) and looks in it for the words the corpus quotes, and the plan page shows a stamp under each source line. The case copilot's list of the days the sources were last checked reads the same stamps from memory: it makes no call to Olostep and spends no credit. Only the public address of each file, taken from the corpus and never from a request, goes to Olostep; nothing a visitor writes or chooses does. The server keeps in memory only a day and the ids of the passages it did not find. The ICICI files and the RBI page never go to Olostep; they are checked by hand. The monitors are deleted and the key revoked before the service ends. |
| Public RBI and bank documents | The corpus. Each source, with its date and address, is in [corpus/SOURCES.md](corpus/SOURCES.md). |

**AI coding tool:** Claude Code (Claude Sonnet 5.5, through Amazon Bedrock), used to write code, tests and documentation. It is the only AI coding tool used. The author has reviewed the code base.

**Container:** the `Dockerfile` starts from the official `python:3.11-slim` image (Python 3.11 on Debian) and installs the pinned libraries below with `pip install --require-hashes`, so each library must match the SHA-256 of a file listed for it; Docker was used to build and run it on the author's laptop.

**Python libraries that run the app** (`requirements.txt`, pinned, each with the SHA-256 of the files it may come from)

| Library | Version | Licence | Used for |
|---|---|---|---|
| FastAPI | 0.165.0 | MIT | The web API (its own dependencies: annotated-doc 0.0.7 MIT, opentelemetry-api 1.45.2 Apache-2.0) |
| Starlette | 1.10.0 | BSD-3-Clause | The web toolkit under FastAPI |
| Pydantic, pydantic-core | 2.14.4, 2.50.5 | MIT | Data shapes and validation (with annotated-types 0.8.0 MIT, typing-inspection 0.4.5 MIT, typing_extensions 4.16.0 PSF-2.0) |
| Uvicorn | 0.54.0 | BSD-3-Clause | The server (with click 8.5.1 BSD-3-Clause, h11 0.16.0 MIT) |
| AnyIO, idna | 4.16.0, 3.20 | MIT, BSD-3-Clause | Async plumbing used by Starlette |

**Only for tests and corpus tools** (`requirements-dev.txt`, pinned and hashed the same way)

| Library | Version | Licence | Used for |
|---|---|---|---|
| pytest | 9.2.0 | MIT | The test runner (with pluggy 1.7.0 MIT, iniconfig 2.3.1 MIT, packaging 26.3 Apache-2.0 or BSD-2-Clause, Pygments 2.21.0 BSD-2-Clause, and on Windows only colorama 0.4.6 BSD) |
| httpx | 0.28.1 | BSD-3-Clause | The test client for the API (with httpcore 1.0.9 BSD-3-Clause, certifi 2026.11.20 MPL-2.0) |
| PyMuPDF | 1.28.2 | AGPL-3.0 or Artifex commercial | Reads the source PDFs when the corpus is cross-checked. The app never imports it. |

**In the page:** no libraries, no build step. The files in `static/` are the files that are read and run; the server only leaves the comments out of the scripts and stylesheets it sends (`app/web.py`; `app/test_shrink.py` holds what that relies on), nothing else in a file is changed, and a first visit went from 68 KB to 51 KB by it (3 Dec 2026). The page's tests use Node's built-in test runner, and a headless Edge or Chrome driven over the DevTools protocol; neither adds a package.

## Challenges and what's next

**Challenges**

- *The sources disagree.* SBI states its own amount limit; HDFC's policy states none, so RBI's floor is shown and labelled as the lowest the limit can be. Where a bank rule and an RBI rule differ, the plan states both and whose each one is.
- *Keeping the model out of the decision.* The model reads words and picks passages. It never writes a rule, a number or a route, and every citation is rebuilt from the corpus.
- *No source, no answer.* Tests hold every claim in a plan to checks against the passages it cites: its numbers, rupee amounts, quoted phrases and document names must appear in them.
- *Hindi without an independent reviewer.* The author reviewed the Hindi on 28 Nov, 30 Nov, 3 Dec and 4 Dec 2026, apart from what Known limits lists as not covered; nobody else has. A flag in each Hindi file brings the "not reviewed" notice back if a line changes without a review, and the fourteen document labels carry their own flag, which is true now; a label that changes goes back to false until the author reviews it again. A language review does not check a bank's rule: only RBI and bank documents do.
- *A shared model budget.* The public model key has a fixed budget and a per-minute limit for everyone, so each address gets its own allowance and the app has to stay useful with the model off.

**Next**

- The remaining engine cells: a joint account with no survivorship clause or with every holder dead, a joint account claimed by a legal heir or a nominee, and a case that mixes a surviving holder's joint account with an account in one name.
- Deployment, and a larger evaluation set reviewed by readers of Hindi.
- A small test with first-time users, with the kit in [docs/USER-TEST.md](docs/USER-TEST.md).
- An independent review of the Hindi text.

## Credits and licence

Built by Aryan, solo. GitHub: [BU1lDR](https://github.com/BU1lDR).

The passages in `corpus/passages.json` are short verbatim extracts from public documents of the RBI, SBI, HDFC Bank and ICICI Bank, kept so that every citation can show the document's own words. Those documents belong to their publishers. Each extract is shown word for word, and [corpus/SOURCES.md](corpus/SOURCES.md) names the document it comes from. The publishers have not been asked for permission to quote them. The RBI's website terms allow accurate reproduction with acknowledgement. The website terms of SBI, HDFC Bank and ICICI Bank restrict copying, displaying or reusing their site content (SBI and ICICI Bank without written approval or permission, HDFC Bank beyond personal, non-commercial use). Whether they reach these extracts has not been put to a lawyer, and [docs/READINESS.md](docs/READINESS.md) quotes each clause. A publisher that wants an extract taken down can write to the address on the privacy page, and it will be taken down.

Licence: the code, tests and documentation are under the [MIT licence](LICENSE). It does not cover the extracts in `corpus/`, which stay the property of their publishers and carry no licence from this project.
