# The data contract (version 2)

What goes into HaqDaar, what comes out, and three invented cases with the exact result each must give.
This folder holds shapes and fixtures only. No rule lives here: the rule engine (built next) decides routes and
checklists, and everything else (screens, the sheet, the what-if toggles, the copilot) reads what it returns.

A shape changes only with a version bump (see Versioning). Extras import from `contract/` and from nowhere else in the
core.

## Files

| File | What it is |
|---|---|
| `models.py` | Every shape (pydantic v2), the vocabularies, `CONTRACT_VERSION` and `RouteFn` |
| `citations.py` | `cite(passage_id)` builds a citation from the corpus; `passage_text`, `collect`, `corpus_retrieved` |
| `docinfo.py` | `DOC_INFO`: a plain label in English and Hindi for each document key |
| `walk.py` | `iter_branches(result)` and `iter_docs(result)`: the two loops every consumer needs |
| `fixtures.py` | `FIXTURES` (three cases with their results), `fixture_route(case)`, `NoFixture` |
| `case.schema.json`, `result.schema.json`, `doc_info.json`, `fixtures/*.json` | Generated from the code; never edited by hand |
| `test_*.py` | The tests, including the checks of every fixture against the corpus |

## The case (what goes in)

`Case` is what the intake produces and what `POST /api/route` accepts. Every fact defaults to `unknown`; the intake
asks only for what is missing. Unknown fields are rejected.

| Field | Values |
|---|---|
| `accounts` | 1 to 12 accounts, unique ids |
| `accounts[].id` | A label the app makes up (`sbi-savings`), lower case, at most 32 characters. Never an account number |
| `accounts[].bank` | `sbi`, `hdfc`, `icici` |
| `accounts[].kind` | `savings`, `term_deposit`, `recurring_deposit` |
| `accounts[].holders` | `single`, `joint`, `unknown` |
| `accounts[].survivorship` | `yes`, `no`, `unknown`: a joint account with a survivorship clause |
| `accounts[].other_holder_alive` | `yes`, `no`, `unknown` |
| `accounts[].nominee` | `yes`, `no`, `unknown`: is a nominee registered on this account |
| `accounts[].balance` | `{low, high}` in whole rupees; `high: null` means no upper bound. Default `{0, null}` is "unknown". A known amount is `low == high`. Round `low` down and `high` up. It is the amount payable on the date of application, accrued interest included (RBI 287) |
| `claimant_role` | `nominee`, `surviving_holder`, `legal_heir`, `unknown` |
| `will`, `will_probated` | `yes`, `no`, `unknown` |
| `dispute` | `yes`, `no`, `unknown`: a contesting claim from anyone |
| `restraining_order` | `yes`, `no`, `unknown`: a court order restraining payment |
| `out_of_scope` | Up to 5 of `current_account`, `locker`, `safe_custody`, `loan`, `other`: things the user mentioned that HaqDaar does not cover |

Not in the contract: what the intake returns beyond a `Case` (the user's own words behind each fact, row 12) and the
Q&A answer shape (row 5). They are defined with the intake and the Q&A, as new models beside these, which does not
bump the version.

## The result (what comes out)

`RouteFn = Callable[[Case], CaseResult]` is the engine's one entry point. Extras take it as an argument. Until the real
engine exists they pass `contract.fixtures.fixture_route`, which returns a copy of the stored result for the three
fixture cases and raises `NoFixture` for any other case. No code change is needed when the real engine replaces it.

```
CaseResult
  contract_version, corpus_retrieved (YYYY-MM-DD)
  notes[]                         result-level notes; every result carries one bank_policy_governs and one at_the_counter
  plans[]                         one per account, in the case's order
    account_id, bank, kind
    threshold?                    inr, basis (bank_stated | rbi_floor), text, citations
    notes[]
    branches[]                    one per route that can apply; empty only with a not_stated note
      route                       one of the six below
      conditions[]                key, status (met | unknown), text, facts[] (JSON pointers into the Case), citations
      checklist[]                 items every claimant on this route needs
        need                      required | if_applicable | bank_may_ask
        docs[]                    more than one: any one will do
          key (DocKey), name (the source's own words), form? (e.g. "Annex 3"), citations
      alternatives[]              empty, or 2+ packages; complete the checklist plus exactly one package
      notes[]
      citations                   what makes this the route
```

### How a screen reads it

- A branch whose conditions are known to fail is not in the result. A condition is therefore `met` or `unknown`,
  never false. Show every `unknown` condition as a question still open ("balance not known yet"); do not hide it.
- Show every branch of a plan. A plan can hold two (the amount decides which applies and is not known yet).
- `need`: `required` is listed as needed by the source; `if_applicable` only in some situations; `bank_may_ask` is
  something the source says the bank may call for. Do not show `bank_may_ask` as a certainty.
- `Threshold.basis`: `bank_stated` is the bank's own figure. `rbi_floor` means the bank's document gives no figure, and
  the amount is the lowest the limit can be under RBI's rule. Never present it as the bank's figure.
- Every `Text` has `en` and may have `hi`. When `hi` is null, show `en` and say the Hindi is not available. The author, a first-language Hindi speaker, reviewed the Hindi of the fixtures on 28 November 2026 and the fourteen document labels on 30 November 2026 (not an independent review,
  and a language review does not check a bank's rule). `DocInfo.hi_reviewed` is true for all fourteen document labels: the author said on 30 November 2026 that it may flip.
  Do not present the Hindi as checked against the sources.
- Render every string as text, never as HTML. In every string a person reads (a `Text`, a `Doc.name`, a `Doc.form`, and
  a citation's `source_title` and `locator`) the models reject: `<` and `>`; control characters, a newline and a tab
  among them; invisible characters that could hide or reorder what a reader sees (zero-width, bidirectional, soft
  hyphen, byte order mark, tag, and the line and paragraph separators); any digit but 0-9 (Devanagari, Arabic-Indic and
  fullwidth digits are refused); and a string that shows nothing. The zero-width non-joiner and joiner stay, because
  Hindi conjuncts need them. A screen that forgets to escape still cannot be turned into markup.
- A citation is a pointer: source, locator, the source's own date. `as_of` (a year, a year and month, or a full date) is
  null for sources that carry none; show `corpus_retrieved` instead. Both dates take the digits 0-9 only. A citation is
  not the passage text.
- The fixtures use three of the six routes. Screens handle all six:

| Route | Rule behind it (RBI paragraph, in `corpus/passages.json` as `rbi.<number>`) |
|---|---|
| `nominee_or_survivor` | A nominee or surviving holder is paid whatever the amount, as a trustee of the legal heirs (284, 286) |
| `legal_heir_up_to_limit` | No nominee, no Will, no contest, no restraining order, and the amount is under the threshold (287, 288) |
| `legal_heir_above_limit` | The same, with the amount above the threshold (290) |
| `will_with_probate` | A Will without dispute: probate or Letter of Administration (291) |
| `will_without_probate` | The bank may act on a Will without probate at its discretion (292) |
| `disputed_or_restrained` | A contest or a court order: probate, Succession Certificate or a court order; payment waits while a restraining order is in force (293) |

- `disputed_or_restrained` rests on one of two facts, which are alternatives: `contest` (a dispute among the heirs or
  among the beneficiaries of a Will) and `court_order` (a court order restraining payment). The route stays while
  either is not ruled out, and lists each one that is not: `met` on a known yes, `unknown` otherwise. While a restraining
  order is in force the plan also carries a `claim_on_hold` note. A plan the sources give no route for has no branch and
  a `not_stated` note.

## Document keys

`DocKey` is the shared key row 7 groups by. A bank's own name for a document is `Doc.name`; the plain label is
`DOC_INFO[key].label` (English and Hindi, in `doc_info.json`). A new key needs a version bump. The Hindi labels are the
author's, reviewed by the author on 30 November 2026, not independently (`hi_reviewed` is true for each). A label changed after that goes back to false until it is reviewed again.

| Key | Plain label | Hindi label (reviewed by the author, not independently) |
|---|---|---|
| `claim_form` | Claim form | दावा फॉर्म |
| `death_proof` | Death certificate | मृत्यु प्रमाण पत्र |
| `ovd` | Identity and address proof (Officially Valid Document) | पहचान और पते का प्रमाण (आधिकारिक रूप से वैध दस्तावेज़) |
| `indemnity_bond` | Bond of indemnity | क्षतिपूर्ति बंधपत्र |
| `surety_bond` | Bond of surety from a third party | किसी तीसरे व्यक्ति का ज़मानती बंधपत्र |
| `disclaimer` | Letter of disclaimer / no objection from other legal heirs | अन्य कानूनी वारिसों का दावा छोड़ने का पत्र या अनापत्ति पत्र |
| `legal_heir_certificate` | Legal Heir Certificate | कानूनी वारिस प्रमाण पत्र |
| `independent_declaration` | Declaration or affidavit about the legal heirs by an independent person | कानूनी वारिसों के बारे में किसी स्वतंत्र व्यक्ति का घोषणा पत्र या शपथ पत्र |
| `succession_certificate` | Succession Certificate | उत्तराधिकार प्रमाण पत्र |
| `probate` | Probate of the Will | वसीयत का प्रोबेट |
| `letter_of_administration` | Letter of Administration | प्रशासन पत्र (लेटर ऑफ एडमिनिस्ट्रेशन) |
| `court_order` | Court order or decree | न्यायालय का आदेश या डिक्री |
| `will_copy` | Copy of the Will | वसीयत की प्रति |
| `acknowledgement_receipt` | Acknowledgement receipt for deposit accounts | जमा खातों की पावती रसीद |

ICICI's "Bond of indemnity along with Surety" is one document with key `indemnity_bond`, because the bank lists it as
one.

## Notes

A note is a statement about the case or its sources. Kinds marked "cited" must carry at least one citation;
`sources_differ` must carry citations from two different sources.

| Kind | Meaning | Cited | In a fixture |
|---|---|---|---|
| `threshold_boundary` | The balance sits on a bank's threshold and the sources disagree about which side it falls on; both branches are shown | yes | yes |
| `threshold_not_stated` | The bank's document gives no figure; the plan uses RBI's floor (`basis: rbi_floor`) | yes | yes |
| `aggregation_unstated` | Two or more accounts at one bank have balances and the sources do not say what the threshold is compared against | yes | no |
| `sources_differ` | A bank rule and an RBI rule, or two sources, say different things; both are stated | yes, two sources | no |
| `not_stated` | The sources are silent: "not in my sources, confirm with the branch" | optional | yes |
| `claim_on_hold` | A court order restraining payment is in force, so the claim is not entertained until it ends (RBI 293) | yes | no |
| `nominee_trustee` | The nominee or survivor receives the money as a trustee of the legal heirs (RBI 284) | yes | yes |
| `nominee_any_amount` | The bank may not ask a nominee or survivor for a Succession Certificate, Letter of Administration, Probate or a bond of indemnity or surety, or a third party's, whatever the amount (RBI 286) | yes | yes |
| `term_deposit_premature` | A term deposit may be closed early on the depositor's death without penal charge (RBI 296, and ICICI's policy 7.1.11) | yes | yes |
| `joint_term_deposit_consent` | Early closure of a joint term deposit needs the consent of the surviving depositors and the legal heirs, unless a joint mandate was given on a survivorship account (RBI 297) | yes | no |
| `document_formality` | What a form has to be executed on or before whom (stamp paper and the like), only where the bank's own document says | yes | yes |
| `at_the_counter` | What the branch gives when a claim is lodged: an acknowledgment, a confirmation once all the required documents are in, and a list of any that are missing (RBI 317). Every result carries one at result level, after the others | yes | yes |
| `out_of_scope` | The user mentioned something not covered (a current account, a locker) | no | no |
| `bank_policy_governs` | "The bank's current policy governs; this is not legal advice." Every result carries one at result level | no | yes |

## The checks every claim text passes

A `Threshold`, `Condition` or `Note` text is a claim about a source. `test_fixtures.py` holds each fixture to the
checks below against the passages that claim cites. The engine's output is held to the same ones.

1. Every number (`\d+(?:,\d+)*`), in English and in Hindi, occurs in a cited passage or its locator. Never write a
   converted figure ("20,000,000" for "2 Crore"). A note that cites nothing holds no digits. The Hindi holds the same
   numbers as its English, each as often.
2. Every rupee amount in the English (a rupee sign and a number, or a number with "lakh" or "crore") is, counted in
   rupees, an amount that a cited passage or its locator also gives in one of those two forms. "2 crores" does not
   pass for a source that says "2 lakh".
3. Every phrase in single quotes is the cited passages' own words (whitespace ignored, whole words only, no space just
   inside the quotes), in English and in Hindi. Quotation marks come in pairs (a possessive such as SBI's is not one).
   A translation is never put in quotes: a Hindi sentence is either a paraphrase without quotes or quotes the English
   words.
4. A `Doc.name` is the source's own words inside one of its cited passages, and a `Doc.form` is a whole token in a cited
   passage or its locator. Where a document with a form cites an annex's own passage, the form is that annex.
5. No list of citations names a passage twice.
6. A condition's `facts` is the one part of the case that its key is about (`no_nomination` is the nominee of the
   plan's own account, `no_will` is the will). `Condition.key` is a free string, so that table lives in the tests.

Also tested: every citation equals what `cite()` builds from the corpus; the committed JSON equals what the code
generates, in the nine files the generator makes, two-space indented, UTF-8, LF, with a final newline; `--write` removes
only stale `*.json` files in `fixtures/`, and a command line without exactly `--write` writes nothing; the on-threshold
fixture's balance is its threshold.

## The decisions

Each is my recommendation; the user can overrule any of them. If one changes, the fixture, its tests and the engine
change together.

1. **A bank rule that conflicts with an RBI rule.** RBI's list is the base. Where a bank's own document speaks on the
   same step, the checklist shows the bank's version, because that is what the branch will ask for, and a
   `sources_differ` note states what RBI says, with both citations, so the claimant can raise it. The engine never
   decides which source is right and never drops an item silently.
2. **A balance exactly on a threshold.** The sources disagree: RBI says "less than" (287), "up to" (288) and "above"
   (290); ICICI's policy says "up to" and "above ₹ 2 crores" while its Annex 3 note says "2 Crore and above". When the
   balance interval has the threshold as its low or high end, both branches are shown, each with its balance condition
   `unknown`, plus a `threshold_boundary` note citing the passages that disagree and telling the user to confirm with
   the branch. Fixture `icici_term_deposit_on_threshold` is this case. A branch is dropped only when the whole interval
   lies on the other side of the threshold: `high` below it drops the above-limit branch, `low` above it drops the
   up-to-limit branch. An interval with the threshold strictly inside it, such as an unknown balance (`{0, null}`),
   shows both branches with no boundary note. A limit that is only RBI's floor (HDFC, `basis: rbi_floor`) can be higher
   than the floor, never lower: a balance wholly below the floor drops the above-limit branch as usual, but a balance at
   or above it drops nothing and gets no `threshold_boundary` note, because the `threshold_not_stated` note already
   sends the claimant to the branch.
3. **Recurring deposits.** In scope as a generic deposit account: RBI 283(2) defines the depositor by "any type of
   deposit account". No passage in the corpus mentions recurring deposits, so the plan carries a `not_stated` note
   saying the documents say nothing specific about them.
4. **What the threshold is compared against.** RBI 287 speaks of "the aggregate amount payable" and does not say what
   is added up. Balances are per account; the engine sums the accounts at one bank for the comparison, which reaches
   the above-limit route sooner, and says so in an `aggregation_unstated` note when a bank has two or more accounts
   with balances. No fixture exercises this; `engine/test_engine.py` does.

**RBI 290 can be read two ways.** Above the threshold it asks for a Succession Certificate with the documents at
288(1) to (3), or for a Legal Heir Certificate or an affidavit by an independent person. It then says that "in such
cases" the bank calls for the documents at 288(1) to (5). That can mean both options or only the second. The fixtures
show the reading where a Succession Certificate needs no bond of indemnity (it matches ICICI's own two lists) and
carry a `not_stated` note telling the user to confirm. Showing the bond as `bank_may_ask` under the first option was
rejected: "may" would understate "shall call for".

## Hooking an extra in

An extra exports `router` (a FastAPI `APIRouter`) and `FLAG`, and imports only from `contract/`. `FLAG` is the name of
an environment variable, for example `"FEATURE_VOICE"`; the flag is on only when that variable is `1` or `true` (any
case) and off otherwise. Core mounts the router when its flag is on. The flags are `FEATURE_VOICE`,
`FEATURE_COUNTER_SHEET`, `FEATURE_WHATIF`, `FEATURE_GATHER` and `FEATURE_COPILOT`.

| Row | Reads | Notes |
|---|---|---|
| 6 counter sheet | a `CaseResult` | Per plan: branches, conditions, checklists, notes, citations with `as_of`, and the result-level notes (`bank_policy_governs`, `at_the_counter`, and `out_of_scope` where it applies) |
| 7 gathering list | `iter_docs(result)` | Group by `doc.key` across plans; labels from `DOC_INFO` |
| 8 what-if | two `Case`s, two `CaseResult`s | Diff by `(account_id, route)` and by `doc.key` |
| 11 copilot | `route_fn(case)` as its tool | The model reads the result as data and never writes a `Text` |
| 10 voice | nothing from the contract | It fires `voice-transcript` with the text |

Core's API, fixed at version 2: `POST /api/route` takes a `Case` and returns a `CaseResult` (422 for an invalid case;
no LLM involved), and `GET /api/features` returns `{"voice", "counter_sheet", "whatif", "gather", "copilot"}` as
booleans.

Page slots: named containers in the host page. Each extra element gets the properties `case`, `result` and `lang`
(`"en"` or `"hi"`). Events bubble and are composed.

| Container id | Holds | Event it fires |
|---|---|---|
| `intake-input` | `<voice-input>` | `voice-transcript`, `detail: {text}` |
| `result-toolbar` | the sheet and gather-list links | none |
| `case-controls` | `<what-if-panel>` | `case-change`, `detail: {case}`; the host re-routes with `POST /api/route` |
| `assistant` | `<case-copilot>` | none |

## Versioning

`CONTRACT_VERSION` is "2". A change to an existing shape or vocabulary (a field, a `Route`, a `DocKey`, a `NoteKind`)
bumps it, and a `CaseResult` made for another version is refused. A new model beside the existing ones does not bump it.
Neither does a stricter check on the same shape (a character a text may no longer hold, a digit a date may no longer
use): no field or vocabulary changes, a screen that reads results sees no difference, and only the engine that makes
them can see one refused.

## Running the tests

From the repo root, in the virtual environment with `requirements-dev.txt` installed:

```
python -m pytest contract
python -m contract.fixtures --write      # regenerate the JSON after changing models.py, docinfo.py or fixtures.py
```

The fixtures read `corpus/passages.json`. Its sources, and what was left out of it, are in `corpus/SOURCES.md`.

## What this contract does not claim

- Three cases, three of six routes. The engine's own tests and the evaluation add the rest.
- The Hindi is the author's, reviewed by the author alone. The fixtures' texts were reviewed on 28 November 2026 and the
  document labels on 30 November 2026 (`hi_reviewed` is true for every label). The tests hold the Hindi to the English's digits, not to its units or its meaning: a wrong
  unit word in the Hindi passes.
- The checklists are hand-written. The tests check that each document's name and form are in its sources, not that no
  document is missing or misplaced. The engine's tests will compare its output with the fixtures; until they exist,
  reading is the check.
- The fixtures are invented: no real person, account or amount appears.
- The tests check every number, quoted phrase, document name and form in a claim against the passages that claim
  cites. They cannot check that a cited passage supports the sentence it is attached to; that is checked by reading,
  so a wrong citation on a sentence with no number and no quotation would pass them.
- Plain text is checked by character category, not by what a reader sees. A character that only looks blank or numeric
  but is no control, format or separator character (the Hangul filler, the braille blank, a lone combining mark, a
  vulgar fraction) passes. A date is checked for its shape, not the calendar: `2025-96-18` passes.
- It is guidance drawn from documents retrieved on the date in `corpus_retrieved`, not legal advice, and the bank's
  current policy governs.
