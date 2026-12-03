# Deck outline

Nine slides, about five minutes if spoken. Every figure on them is this repository's own: the [README](../README.md) shows where each one comes from, and the screenshots are in [`docs/img/`](img/). The last slide says what the project does not cover, so that no slide promises more than the app does.

## 1. Claim Navigator

- **On the slide:** the name; the tagline from the top of the README; "A guide, not legal advice. Not affiliated with any bank or the RBI."
- **Say:** one sentence: when someone dies, it gives the family a clear, cited plan for each bank that held their savings or deposits.

## 2. The problem

- **On the slide:** "After a death, a family often cannot reach the person's money." Three boxes, one per bank: SBI ₹15,00,000 (stated by the bank), ICICI ₹2,00,00,000 (stated by the bank), HDFC no figure stated.
- **Say:** every bank has its own claim forms and its own rules for who may claim. They are spread over the RBI's directions and each bank's own policy and annexures. Most families cannot tell which route applies to them, which documents each bank wants, or where a bank's rule differs from the RBI's. The process is paperwork-heavy and fragmented, and the family waits without money it needs.

## 3. What it does

- **On the slide:** four steps, each with a screenshot: **Describe** in your own words (English, Hindi or Hinglish) ([describe.png](img/describe.png)); **Check** what was read, each fact with the words you wrote ([check-details.png](img/check-details.png)); **Plan**, one per bank, every line cited ([plan-sbi.png](img/plan-sbi.png)); **Ask** a follow-up, answered in the document's own words ([cited-answer.png](img/cited-answer.png)).
- **Also, one line:** **Letter**: paste a bank's letter; the page lists what it asks for, with the document's own words under each item, or says the documents do not mention it.
- **Say:** the family writes what happened, checks and corrects what the model read, and gets a plan for each bank: the claim route, the documents to bring under the bank's own names, the bank's amount limit. A letter from the bank is read the same way: the model points, the page quotes. The app never touches an account, a password or a filing.

## 4. How it works

- **On the slide:** the flow, as in the README: the person's words → a model reads them into a draft card, each fact with the person's own quote → the person checks and corrects it → a rule engine with no model, over 177 passages from 15 source documents → a plan per account with a citation on every line. Beside it: a follow-up question → the model picks passage ids only → the app shows each passage's own words with its citation.
- **Say:** rules decide; the model reads and points. It never writes a rule, a number or a route, and every citation is rebuilt from the corpus by passage id.

## 5. Why it can be trusted

- **On the slide:** four lines. *No source, no answer:* where the documents are silent it says so and sends the person to the branch ([refusal.png](img/refusal.png)). *Model output is checked:* a strict schema, and a fact is kept only if its quote is found in the person's text. *Nothing is kept:* no cookies, no accounts, no case data on the server. *It works with the model off:* the card, the rule engine and the checklists need no model.
- **Say:** these are design choices with tests behind them, not a guarantee. The app asks for no account numbers, passwords or Aadhaar, and refuses text that looks like one before any model call (in a bank's letter they are hidden instead, and the page says how many).

## 6. Evidence

- **On the slide:** 62 hand-written cases and ten pass bars, set before any model ran. On the held-out half: Claude Haiku 4.5 met 10 of 10, Amazon Nova 2 Lite failed 5. Questions the documents do not cover were answered 0 of 6 times by Haiku (6 of 6 by Nova). Automated tests: 3,384. The letter reader has its own 30 invented letters (106 asks, 15 with an instruction aimed at the reader) and nine bars the author has not yet approved: with its first prompt, those instructions got through in 9 of 30 runs on 25 letters; after one change to the prompt Haiku met 9 of 9 on all 30, six of which had been used to choose the new wording. Underneath: "Small test sets: a smoke check, not an accuracy figure."
- **Say:** Haiku passed every bar, so it runs the app. Then the honest part: Haiku failed the English reading bar on the half used for tuning (93.3%) before it passed on the held-out half; the two halves are not independent; and no independent reader of Hindi has reviewed the cases. The letter reader's prompt was changed after instructions got through, so its last clean run is not a held-out test.

## 7. How it is built

- **On the slide:** Python 3.11 with FastAPI, Pydantic and Uvicorn; plain HTTPS from the standard library to the model gateway (Amazon Bedrock Converse API), no provider SDK; the whole corpus cached as the prompt prefix; strict JSON shapes for every input and output; a page with no libraries, no build step (the server only leaves comments out of the scripts and styles it sends) and no third-party scripts or fonts; Node tests and a run in a real headless browser.
- **Say:** small on purpose. The things that decide a plan are plain code that can be read in an afternoon, and each is tested.

## 8. What it does not do

- **On the slide:** SBI, HDFC Bank and ICICI Bank; savings accounts and term deposits. Refused with a reason, not guessed: a joint account with no survivorship clause or with no holder left alive, a joint account claimed by a legal heir or a nominee, a claimant said to be the nominee of an account that has no nominee. The corpus is a snapshot of 21 Nov 2026. The Hindi was reviewed by the author only. The speech provider's data-use terms are not verified. It has not met real users.
- **Say:** each of these is also in the README's "Known limits", with what was and was not checked.

## 9. Next, and where to find it

- **On the slide:** next: the remaining joint-account cases; a larger test set; an independent review of the Hindi text. Links: the repository, the demo video, the live demo (it sleeps when idle, so the first load can take about a minute, and it ends on 31 Dec 2026).
- **Say:** the code and the setup steps are in the repository; the README lists every library, model and API used.
