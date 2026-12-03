# The demo

A video of about three minutes follows one invented family's case through the app, from the first sentence they write to a cited refusal. This page says what it shows, what is real in it, and how to repeat every step yourself. The narration below is the script the narrator reads; the picture is timed to the narrator's voice recording.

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

### The problem, on cards

| Narration | On screen | Caption |
|---|---|---|
| A father dies. His savings are in three banks. Where does the family begin? | Card: a father dies, three banks |  |
| Each bank sets its own limit. SBI: fifteen lakh. ICICI: two crore. HDFC states none. | Card: three banks, three limits (15 lakh, 15 lakh, 2 crore) |  |
| Claim Navigator gives the family one plan, bank by bank, with every line cited. | Card: Claim Navigator |  |

### The family writes what happened

| Narration | On screen | Caption |
|---|---|---|
| Describe what happened in your own words: Hindi, English or Hinglish. No names, no account numbers. | Typing the situation into the box |  |
| Here, a son writes in Hinglish: three accounts, no nominee, no will. | The rest of the text, sped up |  |

### The model reads it

| Narration | On screen | Caption |
|---|---|---|
| An AI model reads the text. Fixed rules, not the model, decide the route. | The box under the notice (the words go to a third-party AI service) is ticked, the button is pressed; the page waits for the model | AI reads, rules decide |

### Every detail comes with the words it came from

| Narration | On screen | Caption |
|---|---|---|
| Everything it found comes with the words you wrote. | The card of details it found | Your own words, quoted |
| 'Akele naam par' means in his name alone. 'About twenty lakh' becomes a range, eighteen to twenty-two. | Two quotes circled: "akele naam par", "lagbhag 20 lakh" |  |

### Two answers only the family can give

| Narration | On screen | Caption |
|---|---|---|
| What the text doesn't settle, you confirm yourself: who is claiming, and whether a court order stops payment. | Two answers clicked, then the plan is requested | You confirm two answers |

### One plan per bank

| Narration | On screen | Caption |
|---|---|---|
| Then a plan for each account, built from dated documents. | The plan appears: "Based on documents retrieved on 21 Nov 2026" |  |
| SBI states its own limit: fifteen lakh. This claim is above it, so the route is different. | SBI: the sentence about the limit circled: "this bank's limit of ₹15 lakh" | Above the limit |
| Each condition is checked against your answers. | Conditions with "Matches your answers" |  |
| The papers to bring, under the bank's own names. | Documents you need, "Its name at the bank" |  |
| And every line points to the document it came from. | The numbered sources, each with its date |  |
| HDFC's policy gives no figure. The app shows the RBI's lowest limit, and says to check with the bank. | HDFC: the sentence about the limit circled: "not stated by the bank; at least ₹15 lakh" | No figure: it says so |
| ICICI states two crore. Within it, claims are settled on simplified documents. | ICICI: the sentence about the limit circled: "within this bank's limit of ₹2 crore" | Within the limit |
| Tick papers off as you collect them. They stay in this tab until you close it. | Two papers ticked off |  |

### A follow-up with a source, and a refusal

| Narration | On screen | Caption |
|---|---|---|
| Ask follow-up questions in any of the three languages. How long does a claim take? | A question typed in Hinglish |  |
| It is the document's own words, and its source: the RBI, paragraph three-nineteen. Fifteen calendar days. | The answer: the document's words, circled, and its source | RBI, para 319 |
| Now something the documents don't cover: inheritance tax. | A second question typed |  |
| No source, no answer. It says so and sends you to the branch. | The refusal: "Ask the bank branch." | No source, no answer |

### The evidence, and where to find the code

| Narration | On screen | Caption |
|---|---|---|
| Ten pass bars were set before any model ran. Claude Haiku 4.5 met all ten on the held-out half. | Card: checked, not just claimed (10 of 10) |  |
| On questions the documents don't cover, it never answered, in six runs. Small test sets: a smoke check, not an accuracy claim. | The same card: 0 of 6, the caveat |  |
| Next: the remaining joint-account cases, a larger test set, and an independent Hindi review. | Card: what's next |  |
| Claim Navigator. The code and the setup steps are on GitHub. | Card: where to find it |  |

## Repeat it yourself

1. Open the page (the live link in the README, or start it locally as the README says).
2. Press **Tell us in your own words**, paste the case text above into the box, tick the box under the notice that the words go to a third-party AI service, and press **Fill in the details from my text**. A card shows each detail it found, with the words you wrote beside it.
3. Answer the two questions the text does not settle: who is claiming (**A legal heir**) and whether a court order stops the bank from paying (**No**).
4. Press **Show my claim plan**. There is one plan for each bank: SBI, HDFC and ICICI. SBI states a limit of ₹15 lakh and ICICI one of ₹2 crore; HDFC states none, so the page says the limit is not stated by the bank, gives the RBI's ₹15 lakh as the lowest it can be, and tells you to check with the bank.
5. Under **Ask about the documents**, type the first question and press **Find the passage**. The answer is the document's own words with its source: the RBI, paragraph 319, fifteen calendar days.
6. Type the second question. The page says that the documents held here do not answer it and sends you to the bank branch.

With the model switched off, the page still works: fill in the answers yourself and the plan is built the same way, because fixed rules, not the model, decide the route.

## Not in the video

The Hindi page, the privacy page and the letter reader (the page where a bank's letter is pasted and read) are not shown. The README lists everything the app does, what was left out and why, and what has not been checked.
