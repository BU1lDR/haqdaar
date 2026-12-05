# Trying the app with first-time users

No session has been run (2 Dec 2026). This is the kit for a small, informal test: who to ask, what to say, what to watch for, what to write down. It looks for the places where a first-time user gets stuck. It is not a study, so it gives no success rate, and it does not check any bank's rule: only the RBI's and the banks' own documents do.

Plan on about 30 minutes a person (an estimate, not measured), and half an hour at the end to add up the sheets.

## Who

- Three to five adults, 18 or over, who have not seen the app and did not help build it.
- At least two whose first language is Hindi, and at least one who reads slowly or usually has someone else read a form to them. They are the people the page is written for.
- Nobody who is grieving now, and nobody is asked about a real death or about their own losses. Everyone works from an invented story card.
- Their own Android phone if they have one: the page is built for low-end phones, so a low-end phone is part of the test. Otherwise the author's phone.

## Know before you start

- Voice input stays off on the live site until the conditions in docs/DEPLOY.md (step 7) hold. A person who looks for a way to speak is a finding, not a fault.
- "Listen" reads the page's own fixed texts (what the page is for, how it works, what to leave out), a question with its answers and, under each account of a plan, that account's route and the names of its documents. It never reads what was typed, an answer that was chosen, a source, a note or a condition, and an account is read only by a voice kept on the phone. In Hindi it reads when the browser has a Hindi voice, and stays silent while a Hindi line of the page waits for the author's review (README, Known limits).
- If a person asks about the Hindi, tell the truth as the README's Known limits states it: the author, whose first language is Hindi, reviewed all of it except what is named there as not covered or not yet reviewed, and nobody else has read any of it.
- As set in docs/DEPLOY.md, the live site counts model calls per address (30 a day, 8 a minute) and for the whole site (60 a day), and everyone on one Wi-Fi or one phone network counts as one address. A session makes about 3 to 6 calls if nothing goes wrong (my estimate): one to read the text and one for each question. Keep to four people a day from one place, or ask the author to raise the day's allowance, as for a recording day (docs/DEPLOY.md, settings table).

## Before each session

1. Open the app in the phone's browser, at its first page. Use the live link once there is one: it also tests a real connection. Until then, the one way tried is the author's own phone on a USB cable: start the app on the computer (README, Quick start), run `adb reverse tcp:8000 tcp:8000`, and open `http://localhost:8000` on the phone. Other ways of reaching it have not been tried.
2. Print or copy out the story card and one notes sheet for the person.
3. On the phone: screen timeout at least 2 minutes, notifications off, battery charged.
4. Have a stopwatch and a pen. Nothing is recorded: no audio, no video, no screen recording, no photographs of the person.

## Story cards

Use card A for one person and card B for the next, and so on. Tell the story in the person's own language, in your own words. Nothing on a card is real. The page asks people to leave out names and numbers, so nobody types any.

- **A (a nominee).** "Your brother died last month. He had a savings account at SBI, and you are named as its nominee. You want to know what to do at the bank."
- **B (two banks, no nominee, no will, balance not known).** "Your father died last month. He had a savings account at SBI and a fixed deposit at HDFC Bank. No nominee is named on either, and he left no will. You are his son or daughter, and you are the one going to the banks. You do not know how much money is in either account."

## Say first

Say this in the person's language: "I am testing the app, not you. Nothing you do is wrong: if something is confusing, that is the app's fault and I need to know. I will write notes, but I will not record your voice or your screen, and I will not write your name. Use only the story on this card, and please do not type real names, numbers or anything about a real person. You can stop at any time. May I begin?" Go on only after a yes. Ask them to say aloud what they are looking at and what they expect to happen.

## Your rules

- Do not teach and do not defend the app. If they ask "what do I press?", answer "What would you try?"
- Do not read the screen to them unless they ask. If they ask, write it down: that is a finding.
- Stuck for 30 seconds: hint 1, point at the part of the screen ("look at the bottom"). Stuck for 60 seconds: hint 2, say what to press. Write down each hint and the time.
- If they look uneasy, stop, thank them, and write down where they stopped. If they bring up a loss of their own, listen, stop the test if they want to, and do not write it down.

## Tasks

Give them one at a time, in this order, in your own words. Mark how each one ended: **alone**, **after hint 1**, **after hint 2**, or **not done**. Task 7 applies only when the live site has the counter sheet on.

1. "Tell the app what happened, the way you would tell a clerk at the bank." *Watch: do they press "Answer the questions" or find "Tell us in your own words" under it (note which; if the first, let them finish and try the other on the next run)? Do they type, press "Try an example" (inside "How it works"; it fills in a sample that is not their story), or look for a way to speak? Do they read the notice about what to leave out? Do they find the box to tick under it, and what do they say ticking it means? (Do not explain it.)*
2. "The app shows what it understood. Is it right? Change anything that is wrong." *Watch: do they read the "You wrote:" lines? Do they leave a wrong answer in place?*
3. "Answer what is left, then get the plan." *Watch: do they understand each question, the "Not sure" choice and the two answers about the amount ("Less than ₹15 lakh", "More than ₹15 lakh")? Do they press the phone's own Back button on a question, and does it take them where they expect (the question before)? Do they find "Show my claim plan"?*
4. "Tell me in your own words what the plan says you must do at SBI." *Watch: can they say it back? Do they understand "Matches your answers" and "Not known yet"? On card B, do they notice that more than one route is shown while an answer is open? Do they see "Your answers (change)" above the plan (the card, folded), and do they open it to change an answer?*
5. "Which papers will you need to take? Tick the ones you already have." *Watch: do they find the list and the tick boxes? Do they see the count above the documents ("0 of 5 documents ready"), does it move when they tick, and can they say what it counts? Do they expect the ticks to be there when they come back to the page after another app, and do they understand that closing the tab clears them?*
6. "Ask the app one question you would want answered." If they have none: "Ask whether you will have to pay inheritance tax." *Watch: do they understand "From the documents:" and "Source:"? What do they do after "The documents held here do not answer this. Ask the bank branch."? Do they trust that, or feel the app failed?*
7. "You go to the bank tomorrow. What do you take with you?" *Watch: do they find "Open the claim checklist for the bank counter"? Would they print it, or show it on the phone?*
8. "Your mother cannot read. How would you show her this?" *Watch: do they find "Answer the questions" (one to a screen, with pictures), "Listen" and, if the live site has the gathering list on, "Pictures" in the list of papers? Do they find "Listen" under each account of the plan? It reads that account's route and the names of its documents, not the sources, notes or conditions, and only with a voice kept on the phone.*

## After the tasks

Ask, and write down the answer in their words:

1. In your own words, what is this app for?
2. What was the hardest part? Was there a word you did not understand?
3. Would you trust it with a real case? What would make you trust it more, or less?
4. What would you tell a relative about it?
5. What is missing?

Then thank them. Do not tell them how they did.

## Notes sheet (one per person)

Header: code (P1, P2 ...), date, age band (18 to 29, 30 to 49, 50 or over), first language, language used in the app, phone and Android version if known, Wi-Fi or mobile data, reading (easily, slowly, asks someone), story card (A or B).

| Task | Alone | Hint 1 | Hint 2 | Not done | Seconds | What they said or did |
|---|---|---|---|---|---|---|
| 1 Describe the case | | | | | | |
| 2 Check what was read | | | | | | |
| 3 Answer, get the plan | | | | | | |
| 4 Say the plan back | | | | | | |
| 5 Papers and ticks | | | | | | |
| 6 A question, a refusal | | | | | | |
| 7 The bank counter | | | | | | |
| 8 Show someone who cannot read | | | | | | |

Write no names, phone numbers or photographs. Keep the sheets outside this repository, which is going to be public, and delete them once the results are written up, and by 31 Dec 2026 at the latest.

## Adding it up

1. For each task, count how many people did it alone, and how many needed a hint or did not finish.
2. List each problem once, with how many of the people met it. Fix first anything that stopped a person completely and anything two or more met.
3. A wording that a person misunderstood is a change to the page's text. A Hindi line that changes goes back to the author for review, and `HINDI_REVIEWED` goes false until then (README, Known limits).
4. What may go into this repository: the number of people, their languages, the counts from step 1 and the problems found, in a few lines, saying that the author asked the people and that the test was small and informal. Never a rate or a percentage. A person's own words go in only if they agreed.
