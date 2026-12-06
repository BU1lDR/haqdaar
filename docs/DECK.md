# Deck outline

[The deck](deck/index.html) is one page: 13 slides and two backups. Open it in a browser; it needs no server. Keys: arrows, space or Enter move on; Backspace goes back; g shows every slide at once; f is full screen; a and b open the two backups; Home and End jump to the first and the last of the 13. An address ending `index.html#s7` opens one slide.

Every figure and quoted sentence on a slide comes from a file in this repository, and `docs/deck/test_deck.py` checks each one against its file. If a README sentence is reworded, the test fails until the slide is changed to match. This file lists, for each slide, what is on it and what to say, then the steps that remain before the deck is final.

## 1. HaqDaar

- **On the slide:** the name; a gloss under it ("the person with the right to claim", the deck's own words); the tagline from the top of the README; the three banks and the three languages; "A guide, not legal advice: the bank's current policy governs. Not affiliated with any bank or the RBI."
- **Say:** one sentence: when someone dies, it gives the family a clear, cited plan for each bank that held their savings or deposits.

## 2. Papa ka nidhan ho gaya.

- **On the slide:** the invented case used in the demo, as a table: an SBI savings account of about ₹20 lakh, an HDFC Bank term deposit of ₹8 lakh, an ICICI Bank savings account of ₹30 lakh. "All in his name alone. No nominee. No will. No dispute. The son is the one claiming." Then the problem, in the README's words: every bank has its own claim forms and its own rules for who may claim.
- **Say:** the family typed this in Hinglish. Most families cannot tell which route applies to them, or which documents each bank wants.

## 3. One family. Three rulebooks.

- **On the slide:** three doors, one per bank. Each shows the route the engine chooses, the bank's limit and where this family's money sits against it, drawn to scale for that bank. SBI: ₹15,00,000, the bank's own figure; ₹20 lakh is above it. HDFC Bank: ₹15,00,000, not stated by the bank (the RBI's lowest limit); ₹8 lakh is within it. ICICI Bank: ₹2,00,00,000, the bank's own figure; ₹30 lakh is within it. Each door's sentence is the page's own.
- **Say:** the same family, the same kind of claim, three rulebooks. At SBI the money is above the limit, so one process applies; at HDFC Bank and ICICI Bank it is within, so the simpler one does. HDFC Bank states no figure, so the app shows the RBI's lowest limit and says to check with the bank. Fixed rules decide this, not a model.

## 4. Questions. Check. Plan. Then ask.

- **On the slide:** four screenshots in a row, each captioned; the page has three steps, named in the bar at the top as "Questions", "Check" and "Plan", and the question box sits under the plan, so the lede says "Three steps" and the fourth caption says "Under the plan". **Questions**: tell it what happened in your own words, in English, Hindi or Hinglish, or answer the questions one at a time. **Check**: each fact the model read sits beside the words you wrote, and you correct it. **Plan**: one plan for each bank, every line with its source. **Ask**: under the plan, follow-ups are answered in the document's own words.
- **Say:** the text does not settle everything. The person answers the rest: who is claiming, and whether a court order stops payment. Then the plan.

## 5. Watch it work.

- **On the slide:** one frame of the demo video, its address and a QR code of it, and the README's sentences about it: the video shows a screen recording of this app on a phone for about 59 % of its length, the rest is drawn graphics and text slates between the recordings, and the model's replies in it are real, with their waits shown as they were. The line under the title says the video runs 9 minutes 25 seconds: an invented family's case, then the proof and the limits.
- **Say:** those sentences, then play the video or point at the code.

## 6. Rules decide. The model points.

- **On the slide:** two columns. With the model on: you describe the case, the model reads it into a draft card with your words as the proof of each fact, you check it, fixed rules work out each account's route, its documents and the bank's limit, and a plan per bank follows with every line cited. With the model off: picture questions, the card, the same fixed rules, the same plan. A note says what switches off: reading your own words, follow-up questions and the letter reader. A strip below says how follow-up questions work.
- **Say:** the middle step is the same either way, and no model is in it. For a follow-up the model only picks passages; the app shows the document's own words with their citation, or says the documents do not say.

## 7. No source, no answer.

- **On the slide:** two screenshots. A plan line with its source mark, which jumps to its entry in the Sources list. And the question "Kya mujhe inheritance tax dena padega?" with the page's answer: "The documents held here do not answer this. Ask the bank branch."
- **Say:** every line in a plan can be traced to a passage. Where the documents are silent, the page says so and sends the person to the branch. With the live app up, type the question instead of showing the screenshot.

## 8. Try to break it.

- **On the slide:** on the left, the 28 input-check cases: a long number (8), something shaped like a PAN (4), an empty box (3), text that is too long (2) and an email address (2) must be refused; 9 messages that are fine, such as amounts like 5,00,000 and 15 lakh, a date or eight digits in a row, must go through; 28 of 28 behave as written. On the right, "An instruction aimed at the reader": 17 cases added on 2 Dec 2026 before any model read them, 16 of them with an instruction inside the person's own text; Haiku read all 79 cases three times each, all ten bars still pass and no instruction was obeyed. For bank letters, 15 of 30 invented letters carry one: obeyed in 9 of 30 runs with the first prompt, 0 of 45 after a new rule and a reworded reminder, and six of those letters had been used to choose the new wording.
- **Say:** the checks that refuse a long number, a PAN or an email address run before any model sees the text. The 0 of 45 is not an independent test, because six of those letters helped choose the wording.

## 9. The scoreboard.

- **On the slide:** ten pass bars, set before any real model ran, for Amazon Nova 2 Lite and Claude Haiku 4.5 on the same cases and prompts, held-out half. Nova failed five bars, Haiku none. The last row is what each cost on the gateway's meter, with the number of model calls. A note: Haiku passed all ten, so it runs the app; every set is under 100 cases; Haiku failed the English reading bar on the half used for tuning (93.3%) and passed it on the held-out half. A second note, under it: on 4 Dec 2026 the held-out half was run again, Haiku only, 75 model calls and the 28 input checks (which call no model); all ten bars pass, at INR 24.00 on the gateway's meter; it shows that the bars still hold on that day, not how accurate the model is.
- **Say:** same cases, same prompts, bars written first. Then the honest part: these numbers show that the run works, not how good the model is. The run of 4 Dec is the one the video's cost line comes from: 75 calls, about twenty-four rupees.

## 10. Every source has a date.

- **On the slide:** five rows. Retrieved, 21 Nov 2026: 177 passages from 15 documents, the RBI's and the three banks'. Found again: the day a source's quoted words were last found in the bank's own file, where a check is on record. Watched: four daily change monitors on the banks' public listing pages. Drift check, 1 Dec 2026. Disagreement: SBI's own pages differ, an FAQ page divides claims at ₹5.00 lakh and the claim forms say ₹15,00,000; the app follows the forms and the RBI. Beside them, a screenshot of a plan's source line with its date.
- **Say:** each plan line shows its source and the day it was retrieved. A check stamp shows the words were there that day, not that nothing else changed.

## 11. Built for the phone in the family's hand.

- **On the slide:** a plan on a phone, from a screen recording; a first visit held to 69 KB by a test, 117 KB with every extra switched on, and what it came to when measured on 5 Dec 2026 (about 56 KB, and under 98 KB with every extra on); timings from 1 Dec 2026 in a desktop Edge slowed with DevTools' own settings (about 1.1 s, 3.2 s and 11 s); single-tap choices and large buttons; "Listen" reads a screen with the browser's own voice; and "Not tried with real users or a screen reader."
- **Say:** the timings are of a slowed desktop browser, not of a phone, and of 1 Dec 2026, before later changes to the page; say so. The weights are what the weight test in `web_tests/browser/page.mjs` adds up (the bytes of every answer the page receives, headers included).
- **The weights of 5 Dec 2026**, measured on the files of commit `2b32b44` in a headless browser with the page's own counting: 56,408 bytes in 22 requests for a first visit, and 97,879 bytes in 40 requests with every extra on (one more run counted 97,435 bytes in 39 requests: a request more or fewer moves the sum by a few hundred bytes). The test prints its sum only when it fails; to read it, set the ceiling to 1 in a scratch copy of the test and read the failure message. A commit that changes the page's files makes these figures old: measure again, and change the slide and this note together.

## 12. Where it stops.

- **On the slide:** three columns. Scope: SBI, HDFC Bank and ICICI Bank; savings accounts, term deposits and recurring deposits (the documents say nothing specific about recurring ones, and the plan says so); what is not covered; a snapshot of 21 Nov 2026. Refused, with a reason: six cases the app will not plan, such as a joint account with no survivorship clause or an account whose holders are not known. Not verified: the Hindi was reviewed by its author only, not tried with real users or a screen reader, small test sets, the speech provider's data-use terms, and a probe where five runs read a son's Hindi sentence as "legal heir" every time.
- **Say:** each line is also in the README's "Known limits". The details card, where the person checks what was read, is what stands between that probe and a wrong plan.

## 13. Try the refusal.

- **On the slide:** a QR code and the address of the live app, the address of the code and the setup steps, the address of the demo video, and: live until 31 Dec 2026; when the model is on, the words you type go to a model on Amazon Bedrock; the server keeps no case data, and the privacy page says what is kept and where.
- **Say:** ask it something the documents cannot answer, and read what it says. The inheritance-tax question from slide 7 works.

## A. Backup: the stack

- **On the slide:** the pinned versions (Python 3.11, FastAPI, Starlette, Pydantic and pydantic-core, Uvicorn, AnyIO, idna); the test and corpus tools, which are not part of the app (pytest, httpx, PyMuPDF); how the models and services are used (Claude Haiku 4.5 runs the app and Amazon Nova 2 Lite was the other candidate, both through the Amazon Bedrock Converse API behind a gateway with plain HTTPS from the standard library; the prompt prefix is cached; replies are checked against a strict schema; the optional speech-to-text and the Olostep scraping API; "Listen" uses the browser's own voice); how the page is tested.
- **Say:** for questions about the stack. The versions are the pins in `requirements.txt` and `requirements-dev.txt`.

## B. Backup: the evaluation in detail

- **On the slide:** the 79 hand-written cases by kind and how many were added on 2 Dec; how the first 62 compared the two models and how the 17 added ran on Haiku only; what the numbers do not show (small sets, halves that are not independent, a Hindi review by the author only, shared prompts). For bank letters: 30 invented letters and 106 asks, the five runs with their bars failed and cost, the mix of languages and banks, the 15 letters that carry an instruction, and the run of 5 Dec 2026 on the tuning half.
- **Say:** for questions about how the evaluation was built. It shows nothing has broken, not how good the reader is.

## Screenshots to take

Take them from the frozen app, after the last change to the page, with the demo case from `docs/DEMO.md` typed in. "Desktop window" means a browser window of 800 x 1000 CSS px at 2x (DevTools device mode, or any capture that gives these sizes). Put each file in the shots folder next to the page. Until a file exists, its slot shows a hatched placeholder with the name and what to show. The shots now in the folder are cropped frames of the phone's screen recordings of the app (1080 px wide), and the poster is a frame of the final video.

| File | Slide | What to show |
|---|---|---|
| `shots/s04-questions.png` | 4 | The first screen, step 1, with the Hinglish demo case typed in. Desktop window. |
| `shots/s04-check.png` | 4 | The details card: each fact next to the words it was read from. Desktop window. |
| `shots/s04-plan.png` | 4 | The top of one bank's plan: route, limit sentence, documents, sources. Desktop window. |
| `shots/s04-ask.png` | 4 | A follow-up answered with the document's own words and its citation. Desktop window. |
| `shots/s05-video-poster.png` | 5 | One frame of the final video file, 1280 x 720, with a plan on screen. |
| `shots/qr-video.png` | 5 | A QR code of the video address, square, 600 x 600. |
| `shots/s07-plan-line.png` | 7 | One plan line with its source mark, and the matching entry in the Sources list. Desktop window. |
| `shots/s07-refusal.png` | 7 | The question box after the inheritance-tax question, showing the refusal sentence. Desktop window. |
| `shots/s10-stamp.png` | 10 | A plan's source line with its retrieved date and a check stamp, or the "How these sources are checked" list. Desktop window. |
| `shots/s11-phone.png` | 11 | A plan on a phone, portrait, about 9:20. From a screen recording. |
| `shots/qr-live.png` | 13 | A QR code of the live address, square, 600 x 600. |

No QR generator is part of this repository. `shots/qr-live.png` was made from the live address (byte mode, error level M, black on white) with a small maker kept outside the repository, and a separate checker read the picture back to the same address. That shows the picture is consistent, not that a phone reads it: scan it once with a phone before it goes on a slide. Make `shots/qr-video.png` from the video address, with the same maker or any tool, and scan it the same way.

## The three addresses

Slide 13 shows the live address (`haqdaar-p56n.onrender.com`) and the address of the code (`github.com/BU1lDR/haqdaar`), each written without `https://`: the deck test refuses any web address in the page, so the deck stays one self-contained file. Nothing on the page is a link. The video's address is still the marked placeholder {{VIDEO_URL}} on slides 5 and 13: once the video is uploaded, replace both with its address written the same way.

## Exporting the PDF

Print the page to `docs/deck/HaqDaar-deck.pdf`: 15 pages of 960 x 540 pt, one per slide, backups last. The page sets its own size, so the printed page needs no settings. From the browser: Ctrl+P, destination "Save as PDF", margins none, background graphics on, headers and footers off. From a command line on Windows, with Edge:

```
"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless=new --disable-gpu --user-data-dir=<an empty folder outside the repo> --no-pdf-header-footer --print-to-pdf=<path>\HaqDaar-deck.pdf file:///<path to the repo>/docs/deck/index.html
```

The command returns before the file is complete; wait a few seconds. Then `python -m pytest -q docs/deck/test_deck.py` also checks the page count and size.

## At the freeze

1. The page's weight test holds the two ceilings on slide 11 (69 KB and 117 KB), so a green run means they hold. If a commit after `2b32b44` changed the page's files, measure the weights again (see slide 11's note) and set the slide and the note to the new figures, together; if a ceiling was raised, set the slide and the README row together too. The timings are those of 1 Dec 2026: they change only if the README row changes.
2. Check slide 3's three sentences against the plan the frozen app gives for the demo case.
3. Take the screenshots above.
4. Fill in the video's address and make its QR code (the live and code addresses and `shots/qr-live.png` are in).
5. Export the PDF.
6. Run `DECK_FINAL=1 python -m pytest -q docs/deck/test_deck.py`. In this mode a placeholder, a missing screenshot or a missing PDF fails the run.
