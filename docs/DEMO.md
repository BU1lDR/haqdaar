# The demo

A video of about seven minutes follows one invented family's case through the app, from the first sentence they write to a cited refusal. It then shows how the app is built, how it was tested, how its sources are kept fresh and where it does not work. This page says what the video shows, what is real in it, and how to repeat every step yourself. The narration below is the script the narrator reads; the picture is timed to the narrator's voice recording.

## What is real

- **The app is the app in this repository**, started from the same code and the same documents, on free hosting. Nothing in the video is mocked. The only settings changed for filming are the two daily allowances of model requests (for each visitor and for the whole app): they were raised on the host while the recordings were made, so that repeated takes were not refused, and set back afterwards.
- **The app is shown on the author's own phone.** The recordings are of the phone's screen, made over a USB cable with Android's `screenrecord`, so the status bar and the navigation buttons show. They take up less than half of the video's length.
- **The rest is drawn.** Between the recordings there are drawings and text slates: the opening screen, the stack of layers (chapter 7), the wall of input checks (8), the ten pass bars (9), the weight of the first screen (10), the daily check and what the plan says when quoted words are missing (11), the edge of the map (13) and the closing screen (14). A drawing is not a recording of the app. Every number on one comes from this repository: the README, the evaluation files, the automated tests and the weights the page's own test measures.
- **The model's replies are real replies.** The page waits for the model, and the video shows the wait as it was measured: a label reads "AI model: N s (measured)". A wait is never cut or sped up.
- **Every cut and every speed-up says so.** Where a recording is trimmed, held on one frame or played faster (at most one and a half times), a caption on the picture says so. The stopwatch in chapter 2 runs on the recording's own time. The case text, the first question and the bank's letter are long, so they were put in the boxes before filming, and the screen says that each was typed or pasted beforehand.
- **One stretch is a recording of a voice.** In chapter 3 the author's spoken Hindi description of the case is a recorded clip, captioned as one, with its words in Latin letters. The caption's words were spelled from what the app's own voice input returned when the clip was run through it once beforehand. Voice is not used live in the video.
- **The family is invented.** No real person's details, no testimonial and no usage figure appear anywhere in it. The bank's letter in chapter 12 is invented too.
- **The closing figures come from this repository**: the evaluation cases and pass bars in [`eval/`](../eval/) (see the README's evaluation section for how the two models were compared) and the automated tests. The test sets are small, so the video calls the result a first check, not an accuracy figure.

## The case

The text for the box (Hinglish; no names and no numbers that identify anyone). In the video only the first sentence is typed on camera; the rest was added to the box before filming.

> Papa ka nidhan ho gaya. Unke akele naam par SBI savings account (lagbhag 20 lakh), HDFC FD (8 lakh) aur ICICI savings account (30 lakh) hain. Nominee nahi hai, will bhi nahi. Main unka beta hoon. Koi jhagda nahi hai.

The two follow-up questions, in Hinglish (the first was put in the box beforehand, the second is typed on camera):

1. Claim kitne din mein settle hota hai?
2. Kya mujhe inheritance tax dena padega?

## Scene by scene

The video has 14 chapters, in this order. Each table is what the narrator says, line by line, and the captions follow the same script; the line above it says what is on screen ("the phone" is a recording of the app, "a drawing" is not). The two model names are written here as in the README. The picture is timed to the recording of the narration.

### C1 Hook

On screen: A dark screen with the Hinglish sentence as text, then the phone: the first screen of the app.

| Line | Narration |
|---|---|
| C1-1 | Papa ka nidhan ho gaya. Ab bank mein kya karna hai? |
| C1-2 | That is the question a family asks in the worst week of their lives. And the answer is different at every bank. |
| C1-3 | This is HaqDaar. Tell it which banks held the money, and it shows the path for each one, with every document on the list tied to the bank's own words, or the RBI's. |
| C1-4 | This is the real app, running on my phone. |

### C2 Just taps

On screen: The phone: the questions answered one at a time, with a stopwatch on screen.

| Line | Narration |
|---|---|
| C2-1 | Not everyone can type a long story on a phone. So one way in is just taps, one question at a time. Watch the clock. |
| C2-2 | If I don't know an answer, I tap 'Not sure'. It never makes me guess. |
| C2-3 | No model runs here. Plain rules do the work, so it works even with the AI switched off. |
| C2-4 | A full plan, from taps alone. |

### C3 In my own words

On screen: The phone: the first sentence typed, and the notice the page shows before the microphone is used. Then the author's recorded Hindi voice clip, captioned as a recording, over the page while it waits for the model; then the card of what the app understood, with the quoted words.

| Line | Narration |
|---|---|
| C3-1 | Or I can tell it what happened, in my own words. Hindi, English or Hinglish, typed or spoken. |
| C3-2 | When I tap the microphone, it asks my permission first, and the privacy page says who receives the audio. |
| C3-3 | Before anything runs, I get a card: what the app understood, and the exact words from my message that each fact came from. |
| C3-4 | If something is wrong, I fix it right here. Nothing moves until I confirm. |
| C3-5 | The model only reads my story. Plain rules choose the route. |

### C4 Three banks

On screen: The phone: the plan, one section for each bank. A source mark is tapped and the page jumps to its entry in the Sources list, which names the document, the paragraph and the date it was retrieved. Documents are ticked off.

| Line | Narration |
|---|---|
| C4-1 | Now the plan. One section for each bank. |
| C4-2 | The route can differ from one bank to the next, because the limit for the simpler route is not the same everywhere. The screen shows each limit and where it comes from. |
| C4-3 | Every document on the list carries a number. Tap it, and I land on its source: which document, which part of it, and when it was checked. |
| C4-4 | As I collect each document, I tick it off. |

### C5 Ask, and be refused

On screen: The phone, in the question box under the plan: one question answered with the document's paragraph and its source, and one refused.

| Line | Narration |
|---|---|
| C5-1 | Now a question, in Hinglish. 'Claim kitne din mein settle hota hai?' |
| C5-2 | The answer is the documents' own paragraphs, each with its source and number. The model never writes the answer. It only points at passages, and the app prints the document's words. |
| C5-3 | Now something the documents do not cover. 'Kya mujhe inheritance tax dena padega?' |
| C5-4 | It refuses, and sends me to the bank branch. No source, no answer. Saying 'I don't know' is the right answer here, and the app is built to say it. |
| C5-5 | That is the idea. The rest of this video is the proof, and the limits. |

### C6 Counter sheet

On screen: The phone: the button, then the counter sheet in a new tab, page by page.

| Line | Narration |
|---|---|
| C6-1 | At the branch, you need paper. Each account gets a counter sheet: two to five A4 pages you can print and carry. |
| C6-2 | It has the documents to bring, and the exact clauses behind them, in the bank's own words. |

### C7 Under the hood

On screen: A drawing: a stack of layers, from the documents at the bottom to plain code and, on top, the model. The model layer is switched off and greys out while the layers under it stay lit.

| Line | Narration |
|---|---|
| C7-1 | Under the hood, a language model, Claude Haiku 4.5, does a few small jobs. |
| C7-2 | It reads my story into facts, and each fact has to quote my own words. It points at passages, to answer a question. And it reads a letter from a bank, to list what the letter asks for. |
| C7-3 | The route, the checklists and the counter sheet are plain code. Switch the model off, and they still work. |
| C7-4 | The app never touches an account or files anything for you. It never asks for an account number, a password, or an Aadhaar number. |
| C7-5 | And it stores no case details after the session. |

### C8 Break my app

On screen: A drawing: a wall of 28 tiles, one for each input check in [`eval/data/guards.json`](../eval/data/guards.json) (19 texts that must be stopped and 9 ordinary texts that must be let through), turning from red to green; the count is on screen.

| Line | Narration |
|---|---|
| C8-1 | I also tried to break it. |
| C8-2 | Empty messages. Invisible characters. A wall of digits. A PAN number. An e-mail address. A UPI id. |
| C8-3 | In the story box and the question box, every one is stopped before the language model sees it. Each case is a test that has to pass. |
| C8-4 | Because someone in a hurry will paste anything, and private numbers do not belong in a chat with a model. |
| C8-5 | A bank's letter is different, because it always carries an account number. So there, numbers, PANs and e-mail addresses are blanked out before the model reads a word. |

### C9 The scoreboard

On screen: A drawing: ten lanes, one for each pass bar, filled from the README's table (Claude Haiku 4.5 fails 0 of 10 bars, Amazon Nova 2 Lite 5 of 10, and a reader that never answers anything fails 4). For C9-6 the run of 4 Dec 2026 is on screen in the README's own words: 75 model calls, all ten bars pass, INR 24.00 on the gateway's meter, and that this "shows that the bars still hold on that day, not how accurate the model is".

| Line | Narration |
|---|---|
| C9-1 | How do I know it works? Before I ran the models head to head, I set ten pass bars. |
| C9-2 | Fields read correctly. Wrong passages. Over-refusals. And the one that matters most: answering when the documents do not cover the question. That one has to be zero. |
| C9-3 | On the held-back half of my cases, Claude Haiku 4.5 passed all ten. Amazon Nova 2 Lite failed five. |
| C9-4 | A reader that never answers anything fails four. So the bars can fail. That is what makes them mean something. |
| C9-5 | On the other half, the one I tuned the prompts on, Haiku had missed one bar. The README says so. |
| C9-6 | A full run of the held-back half, seventy-five model calls, cost about twenty-four rupees. |
| C9-7 | It is still a small set of hand-written cases. Treat it as a first check, not a guarantee. |

### C10 The phone in the family's hand

On screen: A drawing: the weight of the first screen and of the page with every extra switched on, each against the limit the page's test enforces. Then the phone: one tap switches the page to Hindi and another back to English; there is no sign-up.

| Line | Narration |
|---|---|
| C10-1 | This has to work on an ordinary phone. So the first screen is light, and its weight is measured, not guessed. |
| C10-2 | One tap switches the page between English and Hindi. |
| C10-3 | No sign-up, and nothing to install. |

### C11 Fresh sources

On screen: A drawing (a strip of days with a check on each, then the wording the plan shows when a quoted passage is not found) and the phone (a source line with its stamp, and the list that says how each source is checked, with the dates).

| Line | Narration |
|---|---|
| C11-1 | This part is about keeping answers fresh, with Olostep, a web-reading service. |
| C11-2 | Bank rules change. An answer that was right last month can be wrong today. |
| C11-3 | So each checked source carries a stamp: the date its words were last found again in the bank's own file. |
| C11-4 | Every day, a job reads the SBI and HDFC files again, through Olostep, and looks for the exact words the plan quotes. |
| C11-5 | If the words are missing, the plan says so, and tells you to ask the branch. |
| C11-6 | The ICICI files and the RBI pages are checked by hand, and the stamp says that. |
| C11-7 | Olostep also checks, once a day, the pages where each bank lists its documents. If one has changed, the plan says so. |
| C11-8 | It never rewrites an answer on its own. A person reads the file first. |

### C12 The letter

On screen: The phone: a bank's letter (an invented one, put in the box beforehand) and the page's explanation of what it asks for.

| Line | Narration |
|---|---|
| C12-1 | Banks also send letters that are hard to read. I can paste one, and the app explains what it asks for. |
| C12-2 | It is the newest part, and its testing is not finished. The README says where it stands. |

### C13 Where it does not work

On screen: A drawing of the edge of the map. Each limit appears as the line is spoken.

| Line | Narration |
|---|---|
| C13-1 | Now, honestly, where it does not work. |
| C13-2 | It covers savings accounts and fixed deposits at three banks. Lockers, loans, insurance, mutual funds and property are outside it. |
| C13-3 | It is a guide, not legal advice. The bank's current policy always governs, and a branch may still ask for more. |
| C13-4 | Hindi is my first language, and I checked every Hindi line myself. But I am one person, so that is not an independent review. |
| C13-5 | Voice input has been tested with one speaker, so I cannot promise how it handles every accent. |
| C13-6 | The audio goes to a speech provider, and I could not confirm how long they keep it. So the app asks first, and typing always works. |
| C13-7 | The test set is small and hand-written, and its two halves are not fully independent. |
| C13-8 | And the live demo is on free hosting, with model access that ends on the thirty-first of December. After that, the link goes offline, and the code stays. |

### C14 Close

On screen: A drawing: three doors, one for each bank, then the closing screen: the live link and the code are in the description.

| Line | Narration |
|---|---|
| C14-1 | A family in grief should not have to read three rulebooks to find a first step. |
| C14-2 | HaqDaar gives them the path, in their own language, and shows where every document comes from. |
| C14-3 | It is free, and it keeps no case details after your session. The live link and the code are in the description. |

## Repeat it yourself

On the page (the live link in the README, or start it locally as the README says):

1. **Taps only (chapter 2).** On the first screen press **Answer the questions** and answer one question at a time. Where you do not know an answer, tap **Not sure**: the page never makes you guess. At the end press **Show my claim plan**. No model is used on this route.
2. **Your own words (chapter 3).** On the first screen press **Tell us in your own words**, paste the case text above into the box, tick the box under the notice that the words go to a third-party AI service, and press **Fill in the details from my text**. A card shows each detail it found, with **You wrote:** and the words you wrote beside it. This step needs the model; if the host has it switched off, use step 1.
3. Answer what the card marks **Needs an answer**: who is claiming (**A legal heir**) and whether a court order stops the bank from paying (**No**).
4. Press **Show my claim plan** (chapter 4). There is one plan for each bank: SBI, HDFC and ICICI. SBI states a limit of ₹15 lakh and ICICI one of ₹2 crore; HDFC states none, so the page says the limit is not stated by the bank, gives the RBI's ₹15 lakh as the lowest it can be, and tells you to check with the bank. Tap a small source number next to a document: the page jumps to its entry in the Sources list, which names the document, the paragraph and the date it was retrieved.
5. Under **Ask about the documents** (chapter 5), type the first question and press **Find the passage**. The answer is the documents' own passages, each with its source; one of them is the RBI's, paragraph 319, fifteen calendar days.
6. Type the second question. The page says that the documents held here do not answer it and sends you to the bank branch.
7. Press **Open the claim checklist for the bank counter** (chapter 6). A printable page opens in a new tab: two to five A4 pages for each account.
8. At the end of the plan, open **How these sources are checked** (chapter 11). It says which sources are read again every day and which are checked by hand, with the dates.

With the model switched off, the page still works: fill in the answers yourself and the plan is built the same way, because fixed rules, not the model, decide the route.

In a clone of this repository:

9. **The tests (chapter 8).** `pip install -r requirements-dev.txt`, then `python -m pytest -q`. One command runs the Python tests, the page's Node tests and a run of the page in a real headless browser, and no test calls a live model. The README's Tests section says what was run, and when, on the author's machine and in a clean copy of the committed files.
10. **The pass bars (chapter 9).** `python -m eval.run --oracle` checks the harness against a reader that is always right, and `python -m eval.run --null` against one that never answers anything; neither calls a model. The 28 input checks of chapter 8 are among the bars in both. A run on a real model needs the gateway settings and spends from a budget: the README's "Choosing the model" says how and what it cost.
11. **The weight (chapter 10).** The page's browser test, [`web_tests/browser/page.mjs`](../web_tests/browser/page.mjs), adds up the bytes that arrive over the wire for a first visit and for the page with every extra switched on, and fails unless the first comes to under 69,000 and the second to under 117,000.

## Not in the video

The video does not walk through every page of the app. The README lists everything the app does, what was left out and why, and what has not been checked.
