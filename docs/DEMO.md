# The demo

A video of about seven minutes follows one invented family's case through the app, from the first sentence they write to a cited refusal. It then shows how the app is built, how it was tested, how its sources are kept fresh and where it does not work. This page says what the video shows, what is real in it, and how to repeat every step yourself. The narration below is the script the narrator reads; the picture is timed to the narrator's voice recording.

## What is real

- **The app is the app in this repository**, started from the same code and the same documents. Nothing in the video is mocked. The only setting changed for filming is the per-visitor request allowance, raised so that repeated takes are not refused.
- **The model's replies are real replies.** The page waits for the model, and the video shows the wait as it was measured (a label reads "AI model: N s (measured)"). The route engine, which is fixed rules and no model, shows its own measured time.
- **The recording is scripted.** A script types, clicks and scrolls in a real browser, draws the pointer's path, and zooms in on the part the narration is about. The recording browser asks for reduced motion, so the waiting ring on a button stands still instead of spinning, and it lifts the page's content-security policy so that the pointer, circles and captions can be drawn on top; the app's own files are not changed. The script does not change what the page says. It checks the page against what the narration claims (the quotes on the card, the three limits on the plan, the cited paragraph in the answer) and stops with an error if the page says something else.
- **One stretch is sped up, and says so.** The case text is long, so after the first sentence it is typed faster and a label reads "Typing sped up".
- **The family is invented.** No real person's details, no testimonial and no usage figure appear anywhere in it.
- **The closing figures come from this repository**: the evaluation cases and pass bars in [`eval/`](../eval/) (see the README's evaluation section for how the two models were compared) and the automated tests. The test sets are small, so the card calls the result a smoke check, not an accuracy figure.

## The case

The text typed into the box (Hinglish; no names and no numbers that identify anyone):

> Papa ka nidhan ho gaya. Unke akele naam par SBI savings account (lagbhag 20 lakh), HDFC FD (8 lakh) aur ICICI savings account (30 lakh) hain. Nominee nahi hai, will bhi nahi. Main unka beta hoon. Koi jhagda nahi hai.

The two follow-up questions, typed in Hinglish:

1. Claim kitne din mein settle hota hai?
2. Kya mujhe inheritance tax dena padega?

## Scene by scene

The video has 14 chapters, in this order. Each table is what the narrator says, line by line, and the captions follow the same script; the line above it says what is on screen. The two model names are written here as in the README. The picture is timed to the recording of the narration.

### C1 Hook

On screen: A dark screen, then the phone. The Hinglish sentence appears as text, and the app opens.

| Line | Narration |
|---|---|
| C1-1 | Papa ka nidhan ho gaya. Ab bank mein kya karna hai? |
| C1-2 | That is the question a family asks in the worst week of their lives. And the answer is different at every bank. |
| C1-3 | This is HaqDaar. Tell it which banks held the money, and it shows the path for each one, with every document on the list tied to the bank's own words, or the RBI's. |
| C1-4 | This is the real app, running on my phone. |

### C2 Just taps

On screen: The app on the phone: the questions answered one at a time, with a stopwatch on screen.

| Line | Narration |
|---|---|
| C2-1 | Not everyone can type a long story on a phone. So one way in is just taps, one question at a time. Watch the clock. |
| C2-2 | If I don't know an answer, I tap 'Not sure'. It never makes me guess. |
| C2-3 | No model runs here. Plain rules do the work, so it works even with the AI switched off. |
| C2-4 | A full plan, from taps alone. |

### C3 In my own words

On screen: A story typed, then spoken (the spoken story is a recorded clip, captioned as one, not a live take; the app's own voice input turned it into text once, beforehand), and the card of what the app understood, with the quoted words.

| Line | Narration |
|---|---|
| C3-1 | Or I can tell it what happened, in my own words. Hindi, English or Hinglish, typed or spoken. |
| C3-2 | When I tap the microphone, it asks my permission first, and the privacy page says who receives the audio. |
| C3-3 | Before anything runs, I get a card: what the app understood, and the exact words from my message that each fact came from. |
| C3-4 | If something is wrong, I fix it right here. Nothing moves until I confirm. |
| C3-5 | The model only reads my story. Plain rules choose the route. |

### C4 Three banks

On screen: The plan, one section for each bank. A source mark is tapped and lands on the bank's own words. Documents are ticked off.

| Line | Narration |
|---|---|
| C4-1 | Now the plan. One section for each bank. |
| C4-2 | The route can differ from one bank to the next, because the limit for the simpler route is not the same everywhere. The screen shows each limit and where it comes from. |
| C4-3 | Every document on the list carries a number. Tap it, and I land on the bank's own words, or the RBI's. Not my summary. Their text. |
| C4-4 | As I collect each document, I tick it off. |

### C5 Ask, and be refused

On screen: In the question box under the plan: one question answered with the document's paragraph and its source, and one refused.

| Line | Narration |
|---|---|
| C5-1 | Now a question, in Hinglish. 'Claim kitne din mein settle hota hai?' |
| C5-2 | The answer is the documents' own paragraphs, each with its source and number. The model never writes the answer. It only points at passages, and the app prints the document's words. |
| C5-3 | Now something the documents do not cover. 'Kya mujhe inheritance tax dena padega?' |
| C5-4 | It refuses, and sends me to the bank branch. No source, no answer. Saying 'I don't know' is the right answer here, and the app is built to say it. |
| C5-5 | That is the idea. The rest of this video is the proof, and the limits. |

### C6 Counter sheet

On screen: The counter sheet, page by page.

| Line | Narration |
|---|---|
| C6-1 | At the branch, you need paper. Each account gets a counter sheet: two to five A4 pages you can print and carry. |
| C6-2 | It has the documents to bring, and the exact clauses behind them, in the bank's own words. |

### C7 Under the hood

On screen: A 3D stack of layers. The model layer is switched off and greys out while the plan stays.

| Line | Narration |
|---|---|
| C7-1 | Under the hood, a language model, Claude Haiku 4.5, does a few small jobs. |
| C7-2 | It reads my story into facts, and each fact has to quote my own words. It points at passages, to answer a question. And it reads a letter from a bank, to list what the letter asks for. |
| C7-3 | The route, the checklists and the counter sheet are plain code. Switch the model off, and they still work. |
| C7-4 | The app never touches an account or files anything for you. It never asks for an account number, a password, or an Aadhaar number. |
| C7-5 | And it stores no case details after the session. |

### C8 Break my app

On screen: A wall of tiles, one for each of these test cases, turning from red to green; the count is on screen.

| Line | Narration |
|---|---|
| C8-1 | I also tried to break it. |
| C8-2 | Empty messages. Invisible characters. A wall of digits. A PAN number. An e-mail address. A UPI id. |
| C8-3 | In the story box and the question box, every one is stopped before the language model sees it. Each case is a test that has to pass. |
| C8-4 | Because someone in a hurry will paste anything, and private numbers do not belong in a chat with a model. |
| C8-5 | A bank's letter is different, because it always carries an account number. So there, numbers, PANs and e-mail addresses are blanked out before the model reads a word. |

### C9 The scoreboard

On screen: Ten lanes, one for each pass bar, filled from the README's table (Haiku 0 of 10 bars failed, Nova 2 Lite 5 of 10). For C9-6 the run of 4 Dec 2026 is on screen in the README's own words: 75 model calls, all ten bars pass, INR 24.00 on the gateway's meter, and that this "shows that the bars still hold on that day, not how accurate the model is".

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

On screen: A bar for the weight of the first screen, measured; the page switching between English and Hindi; no sign-up.

| Line | Narration |
|---|---|
| C10-1 | This has to work on an ordinary phone. So the first screen is light, and its weight is measured, not guessed. |
| C10-2 | One tap switches the page between English and Hindi. |
| C10-3 | No sign-up, and nothing to install. |

### C11 Fresh sources

On screen: A stamp under a source line, a calendar strip of daily checks, and the wording the plan shows when a quoted passage is not found.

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

On screen: A bank's letter pasted in, and the explanation beside it.

| Line | Narration |
|---|---|
| C12-1 | Banks also send letters that are hard to read. I can paste one, and the app explains what it asks for. |
| C12-2 | It is the newest part, and its testing is not finished. The README says where it stands. |

### C13 Where it does not work

On screen: A graphic of the edge of the map. Each limit appears as the line is spoken.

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

On screen: The three doors, one for each bank, then the live link and the code.

| Line | Narration |
|---|---|
| C14-1 | A family in grief should not have to read three rulebooks to find a first step. |
| C14-2 | HaqDaar gives them the path, in their own language, and shows where every document comes from. |
| C14-3 | It is free, and it keeps no case details after your session. The live link and the code are in the description. |

## Repeat it yourself

1. Open the page (the live link in the README, or start it locally as the README says).
2. Press **Tell us in your own words**, paste the case text above into the box, tick the box under the notice that the words go to a third-party AI service, and press **Fill in the details from my text**. A card shows each detail it found, with the words you wrote beside it.
3. Answer the two questions the text does not settle: who is claiming (**A legal heir**) and whether a court order stops the bank from paying (**No**).
4. Press **Show my claim plan**. There is one plan for each bank: SBI, HDFC and ICICI. SBI states a limit of ₹15 lakh and ICICI one of ₹2 crore; HDFC states none, so the page says the limit is not stated by the bank, gives the RBI's ₹15 lakh as the lowest it can be, and tells you to check with the bank.
5. Under **Ask about the documents**, type the first question and press **Find the passage**. The answer is the document's own words with its source: the RBI, paragraph 319, fifteen calendar days.
6. Type the second question. The page says that the documents held here do not answer it and sends you to the bank branch.

With the model switched off, the page still works: fill in the answers yourself and the plan is built the same way, because fixed rules, not the model, decide the route.

## Not in the video

The video does not walk through every page of the app. The README lists everything the app does, what was left out and why, and what has not been checked.
