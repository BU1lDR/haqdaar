"""The fixtures: invented cases, each with the result the engine must give.

No real person or account appears. Every document name and form label is the source's own words, and every number in
a Threshold, Condition or Note sits in a passage that claim cites; test_fixtures.py checks both against the corpus.
The Hindi was reviewed by the author on 28 November 2026 (not an independent review).

The JSON files next to this module are generated from here: python -m contract.fixtures --write
"""
import json
import sys
from pathlib import Path

from contract.citations import cite, corpus_retrieved
from contract.docinfo import DOC_INFO
from contract.models import (
    Account, AccountPlan, Balance, Branch, Case, CaseResult, ChecklistItem, Condition, Doc, Note, Text, Threshold,
)

HERE = Path(__file__).resolve().parent


class NoFixture(LookupError):
    """fixture_route has no stored result for the case it was given."""


def _cites(ids):
    return [cite(i) for i in ids]


def _t(en, hi):
    return Text(en=en, hi=hi)


def _d(key, name, ids, form=None):
    return Doc(key=key, name=name, form=form, citations=_cites(ids))


def _i(need, *docs):
    return ChecklistItem(need=need, docs=list(docs))


def _cond(key, status, en, hi, fact, ids):
    return Condition(key=key, status=status, text=_t(en, hi), facts=[fact], citations=_cites(ids))


def _note(kind, en, hi, ids=()):
    return Note(kind=kind, text=_t(en, hi), citations=_cites(ids))


def _threshold(inr, basis, en, hi, ids):
    return Threshold(inr=inr, basis=basis, text=_t(en, hi), citations=_cites(ids))


def _counter_note():
    """Every result carries this one too, after the others: what the branch gives when a claim is lodged (RBI 317)."""
    return _note(
        "at_the_counter",
        "RBI says a claim can be lodged at any branch of the bank, against an acknowledgment. Ask for it. If all the "
        "required documents have been submitted, the bank must also give you a confirmation of that. If any are pending, "
        "incomplete or incorrect, the bank must list them for you when it acknowledges the claim, and give you a "
        "confirmation once all the required documents have been received.",
        "RBI के अनुसार दावा बैंक की किसी भी शाखा में पावती के साथ दर्ज कराया जा सकता है। पावती माँगें। अगर सभी ज़रूरी "
        "दस्तावेज़ जमा हो चुके हैं, तो बैंक को इसकी पुष्टि भी देनी होती है। अगर कोई दस्तावेज़ बाकी, अधूरा या गलत है, "
        "तो बैंक को दावे की पावती देते समय उनकी सूची बतानी होती है, और सभी ज़रूरी दस्तावेज़ मिल जाने पर पुष्टि देनी "
        "होती है।",
        ["rbi.317"],
    )


def _policy_note():
    """Every result carries this; it is the one note that cites nothing, so it holds no number."""
    return _note(
        "bank_policy_governs",
        "This is guidance drawn from the documents retrieved on the date shown. It is not legal advice, "
        "and the bank's current policy governs.",
        "यह मार्गदर्शन दिखाई गई तारीख को प्राप्त दस्तावेज़ों पर आधारित है। यह कानूनी सलाह नहीं है, और बैंक की "
        "मौजूदा नीति ही मान्य है।",
    )


def _heir_conditions(i, balance):
    """The four provisos of RBI para 287 (all met on the facts of these cases), then the balance condition."""

    def met(key, en, hi, fact):
        return _cond(key, "met", en, hi, fact, ["rbi.287"])

    return [
        met("no_nomination", "No nominee is registered on the account",
            "खाते में कोई नॉमिनी दर्ज नहीं है", f"/accounts/{i}/nominee"),
        met("no_will", "The depositor left no will", "जमाकर्ता ने कोई वसीयत नहीं छोड़ी", "/will"),
        met("no_contest", "No one is contesting the claim", "कोई भी इस दावे का विरोध नहीं कर रहा है", "/dispute"),
        met("no_restraining_order", "No court order restrains the payment",
            "भुगतान पर रोक लगाने वाला न्यायालय का कोई आदेश नहीं है", "/restraining_order"),
        balance,
    ]


# ---- two_banks_no_nominee: SBI and HDFC, balance unknown, so each bank shows both legal-heir routes -------------------

def _bank_docs(p, rbi):
    """Every document SBI and HDFC list in Annex I-B to I-E; the two banks print the same words under their own ids."""
    b6 = f"{p}.i-b.6"
    return {
        "claim_form": _d("claim_form", "Application Form for Settlement of Claim in Deposit Accounts",
                         [f"{p}.i-b.title", rbi], "Annex I-B"),
        "death_proof": _d("death_proof", "Death certificate (of deceased customer)", [b6, rbi]),
        "ovd": _d("ovd", "Officially Valid Document", [b6, rbi]),
        "indemnity": _d("indemnity_bond", "Bond of indemnity signed by Claimant(s)", [b6, f"{p}.i-c.title", rbi],
                        "Annex I-C"),
        "surety": _d("surety_bond", "Bond of indemnity/ surety signed by Third Party(ies)",
                     [b6, f"{p}.i-c.title", f"{p}.i-c.fn", rbi], "Annex I-C"),
        "disclaimer": _d("disclaimer", "Letter of disclaimer/ no objection from non-claimant legal heir(s)",
                         [b6, f"{p}.i-d.title", rbi], "Annex I-D"),
        "lhc": _d("legal_heir_certificate", "Legal Heir Certificate", [b6, rbi]),
        "declaration": _d("independent_declaration",
                          "Declaration/ Affidavit from an independent person regarding the legal heir(s) of the "
                          "deceased customer", [b6, f"{p}.i-e.title", rbi], "Annex I-E"),
        "succession": _d("succession_certificate", "Succession Certificate", [b6, rbi]),
    }


def _bank_plan(p, i, threshold, notes):
    """The plan for one SBI or HDFC savings account (index i in the case) when no nominee is registered."""
    up, above = _bank_docs(p, "rbi.288"), _bank_docs(p, "rbi.290")
    stamp = [f"{p}.i-c.title", f"{p}.i-d.title", f"{p}.i-e.title", f"{p}.i-e.fn"]
    balance = f"/accounts/{i}/balance"
    return AccountPlan(
        account_id=f"{p}-savings", bank=p, kind="savings", threshold=threshold, notes=notes,
        branches=[
            Branch(
                route="legal_heir_up_to_limit",
                conditions=_heir_conditions(i, _cond(
                    "balance_up_to_threshold", "unknown",
                    "The amount payable is within the bank's limit for the simplified procedure "
                    "(balance not known yet)",
                    "देय राशि बैंक की सरल प्रक्रिया की सीमा के भीतर है (शेष राशि अभी ज्ञात नहीं)",
                    balance, ["rbi.287", "rbi.288"])),
                checklist=[
                    _i("required", up["claim_form"]),
                    _i("required", up["death_proof"]),
                    _i("required", up["ovd"]),
                    _i("required", up["indemnity"]),
                    _i("if_applicable", up["disclaimer"]),
                    _i("required", up["lhc"], up["declaration"]),
                ],
                notes=[_note(
                    "document_formality",
                    "The bond of indemnity, the letter of disclaimer and the declaration are printed with the line "
                    "'To be duly stamped as per the Stamp Act applicable to the State'. The sources do not give the "
                    "stamp amount, so ask the branch. The declaration has to be sworn as an affidavit before a "
                    "Notary Public, Judge or Magistrate only if the claim amount is above the threshold limit.",
                    "क्षतिपूर्ति बंधपत्र, अनापत्ति पत्र और घोषणा पत्र पर छपा है कि उन पर राज्य में लागू स्टाम्प अधिनियम के "
                    "अनुसार स्टाम्प लगना चाहिए। स्रोतों में स्टाम्प की राशि नहीं दी गई है, इसलिए शाखा से पूछें। घोषणा को "
                    "शपथ पत्र के रूप में नोटरी पब्लिक, न्यायाधीश या मजिस्ट्रेट के सामने शपथपूर्वक देना तभी ज़रूरी है जब "
                    "दावे की राशि सीमा से अधिक हो।",
                    stamp)],
                citations=_cites(["rbi.287", "rbi.288", f"{p}.i-b.title"]),
            ),
            Branch(
                route="legal_heir_above_limit",
                conditions=_heir_conditions(i, _cond(
                    "balance_above_threshold", "unknown",
                    "The amount payable is above the bank's limit (balance not known yet)",
                    "देय राशि बैंक की सीमा से अधिक है (शेष राशि अभी ज्ञात नहीं)",
                    balance, ["rbi.290"])),
                checklist=[
                    _i("required", above["claim_form"]),
                    _i("required", above["death_proof"]),
                    _i("required", above["ovd"]),
                    _i("bank_may_ask", above["surety"]),
                ],
                alternatives=[
                    [_i("required", above["succession"])],
                    [
                        _i("required", above["indemnity"]),
                        _i("if_applicable", above["disclaimer"]),
                        _i("required", above["lhc"], above["declaration"]),
                    ],
                ],
                notes=[
                    _note(
                        "not_stated",
                        "RBI's wording can be read two ways on whether a bond of indemnity is also needed together "
                        "with a Succession Certificate. The checklist shows the reading where it is not needed; ask "
                        "the branch to confirm.",
                        "RBI के शब्दों को दो तरह से पढ़ा जा सकता है कि उत्तराधिकार प्रमाण पत्र के साथ क्षतिपूर्ति बंधपत्र भी "
                        "चाहिए या नहीं। सूची में वही अर्थ लिया गया है जिसमें इसकी ज़रूरत नहीं है; शाखा से पुष्टि कर लें।",
                        ["rbi.290"]),
                    _note(
                        "document_formality",
                        "When the claim is above the threshold limit, the declaration has to be sworn as an "
                        "affidavit before a Notary Public, Judge or Magistrate. The bond, the letter of disclaimer "
                        "and the declaration are printed with the line 'To be duly stamped as per the Stamp Act "
                        "applicable to the State'. The sources do not give the stamp amount, so ask the branch.",
                        "जब दावा सीमा से अधिक का हो, तब घोषणा को शपथ पत्र के रूप में नोटरी पब्लिक, न्यायाधीश या मजिस्ट्रेट के "
                        "सामने शपथपूर्वक देना ज़रूरी है। बंधपत्र, अनापत्ति पत्र और घोषणा पत्र पर छपा है कि उन पर राज्य में "
                        "लागू स्टाम्प अधिनियम के अनुसार स्टाम्प लगना चाहिए। स्रोतों में स्टाम्प की राशि नहीं दी गई है, "
                        "इसलिए शाखा से पूछें।",
                        [f"{p}.i-e.fn"] + stamp[:3]),
                ],
                citations=_cites(["rbi.290", f"{p}.i-b.title"]),
            ),
        ],
    )


def _two_banks():
    case = Case(
        accounts=[
            Account(id="sbi-savings", bank="sbi", kind="savings", holders="single", nominee="no"),
            Account(id="hdfc-savings", bank="hdfc", kind="savings", holders="single", nominee="no"),
        ],
        claimant_role="legal_heir", will="no", dispute="no", restraining_order="no",
    )
    sbi = _threshold(
        1_500_000, "bank_stated",
        "The office-use section of SBI's claim form says sureties are waived for amounts up to ₹15,00,000. "
        "RBI sets the threshold limit at ₹15 lakh or such higher limit as the bank fixes.",
        "SBI के दावा फॉर्म के कार्यालय-उपयोग वाले भाग में लिखा है कि ₹15,00,000 तक की राशि पर जमानत माफ़ है। "
        "RBI के अनुसार सीमा ₹15 लाख है, या बैंक द्वारा तय की गई इससे ऊँची सीमा।",
        ["sbi.i-b.office-use", "rbi.283"])
    hdfc = _threshold(
        1_500_000, "rbi_floor",
        "HDFC's policy gives no figure; it refers to a limit approved by the bank's board. RBI's threshold limit is "
        "₹15 lakh or such higher limit as the bank fixes, so ₹15 lakh is shown as the lowest the limit can be.",
        "HDFC की नीति में कोई राशि नहीं दी गई है; उसमें बैंक के बोर्ड द्वारा स्वीकृत सीमा का उल्लेख है। RBI "
        "के अनुसार सीमा ₹15 लाख है, या बैंक द्वारा तय की गई इससे ऊँची सीमा, इसलिए यहाँ ₹15 लाख को न्यूनतम "
        "सीमा के रूप में दिखाया गया है।",
        ["hdfc.policy.5.i.d", "rbi.283"])
    not_stated = _note(
        "threshold_not_stated",
        "HDFC's policy does not state the limit as a figure. Ask the branch for the current limit before relying on "
        "the amount shown.",
        "HDFC की नीति में सीमा राशि के रूप में नहीं दी गई है। यहाँ दी गई राशि पर भरोसा करने से पहले शाखा से "
        "मौजूदा सीमा पूछ लें।",
        ["hdfc.policy.5.i.d"])
    result = CaseResult(
        corpus_retrieved=corpus_retrieved(),
        plans=[_bank_plan("sbi", 0, sbi, []), _bank_plan("hdfc", 1, hdfc, [not_stated])],
        notes=[_policy_note(), _counter_note()],
    )
    return case, result


# ---- nominee_icici: a registered nominee claims, so the amount does not matter ---------------------------------------

def _nominee_icici():
    case = Case(
        accounts=[Account(id="icici-savings", bank="icici", kind="savings", holders="single", nominee="yes",
                          balance=Balance(low=400_000, high=600_000))],
        claimant_role="nominee",
    )
    docs, route = "icici.policy.3.1.1.a.docs", "icici.policy.3.1.1.a.i-iii"
    branch = Branch(
        route="nominee_or_survivor",
        conditions=[
            _cond("nominee_registered", "met", "A nominee is registered on the account",
                  "खाते में नॉमिनी दर्ज है", "/accounts/0/nominee", [route]),
            _cond("claimant_is_nominee", "met", "The claimant is the registered nominee",
                  "दावेदार खाते में दर्ज नॉमिनी है", "/claimant_role", [route]),
            _cond("no_restraining_order", "unknown",
                  "No court order restrains the payment as on the date of settlement",
                  "निपटान की तारीख को भुगतान पर रोक लगाने वाला न्यायालय का कोई आदेश नहीं है", "/restraining_order",
                  ["rbi.284"]),
        ],
        checklist=[
            _i("required", _d("claim_form", "Claim form duly signed by the nominee(s)", [docs, "icici.annex1.title"],
                              "Annex 1")),
            _i("required", _d("death_proof", "Death certificate of the deceased depositor(s)", [docs])),
            _i("required", _d("ovd", "Officially Valid Document of the nominee/ survivor", [docs])),
            _i("required", _d("acknowledgement_receipt", "Acknowledgement Receipt for deposit accounts", [docs],
                              "Annex 10")),
        ],
        notes=[
            _note(
                "nominee_trustee",
                "The nominee receives the payment as a trustee of the legal heirs, so the payment does not affect any "
                "right or claim a person may have against the nominee to the extent of the amount paid. The bank "
                "must make this clear to the nominee in writing.",
                "नॉमिनी को यह भुगतान कानूनी वारिसों के न्यासी (ट्रस्टी) के रूप में मिलता है, इसलिए भुगतान की गई राशि "
                "तक नॉमिनी के विरुद्ध किसी व्यक्ति का जो भी अधिकार या दावा हो, वह इस भुगतान से प्रभावित नहीं होता। "
                "बैंक को यह बात नॉमिनी को लिखित में स्पष्ट करनी होती है।",
                ["rbi.284"]),
            _note(
                "nominee_any_amount",
                "The bank cannot insist on legal documents such as a Succession Certificate, Letter of Administration "
                "or Probate of Will, or ask for a bond of indemnity or surety from the nominee, the survivor or a third "
                "party, whatever the amount in the account.",
                "बैंक उत्तराधिकार प्रमाण पत्र, प्रशासन पत्र या वसीयत का प्रोबेट जैसे कानूनी दस्तावेज़ों पर ज़ोर नहीं "
                "दे सकता, और नॉमिनी, जीवित खाताधारक या किसी तीसरे व्यक्ति से क्षतिपूर्ति बंधपत्र या जमानत भी नहीं "
                "माँग सकता; खाते में चाहे जितनी भी राशि हो।",
                ["rbi.286"]),
        ],
        citations=_cites([route, "rbi.286", docs]),
    )
    plan = AccountPlan(account_id="icici-savings", bank="icici", kind="savings", branches=[branch])
    return case, CaseResult(corpus_retrieved=corpus_retrieved(), plans=[plan], notes=[_policy_note(), _counter_note()])


# ---- icici_term_deposit_on_threshold: a balance of exactly ICICI's limit, where its own papers disagree --------------

def _icici_fd():
    case = Case(
        accounts=[Account(id="icici-fd", bank="icici", kind="term_deposit", holders="single", nominee="no",
                          balance=Balance(low=20_000_000, high=20_000_000))],
        claimant_role="legal_heir", will="no", dispute="no", restraining_order="no",
    )
    bi, bii, surety = "icici.policy.3.1.1.b.i", "icici.policy.3.1.1.b.ii", "icici.annex3.surety-note"

    def balance(key, side_en, side_hi):
        return _cond(
            key, "unknown",
            f"The amount payable is {side_en} the bank's limit (the balance is exactly at the limit, and the bank's "
            "documents differ on which side that falls)",
            f"देय राशि बैंक की सीमा {side_hi} (शेष राशि ठीक सीमा पर है, और बैंक के अपने दस्तावेज़ों में यह अलग-अलग लिखा है "
            "कि यह किस ओर आती है)",
            "/accounts/0/balance", [bi, bii, surety])

    def formality():
        return _note(
            "document_formality",
            "The bond of indemnity, the letter of disclaimer and the declaration or affidavit (Annexes 3, 4 and 5) "
            "are printed with the line 'To be duly stamped as per the Stamp Act applicable to the State'. The sources "
            "do not give the stamp amount, so ask the branch.",
            "क्षतिपूर्ति बंधपत्र, अनापत्ति पत्र और घोषणा पत्र या शपथ पत्र (Annex 3, 4 और 5) पर छपा है कि उन पर राज्य में लागू "
            "स्टाम्प अधिनियम के अनुसार स्टाम्प लगना चाहिए। स्रोतों में स्टाम्प की राशि नहीं दी गई है, इसलिए शाखा से पूछें।",
            ["icici.annex3.title", "icici.annex4.title", "icici.annex5.title"])

    def disclaimer(src):
        return _i("if_applicable", _d("disclaimer", "Letter of disclaimer/ no objection from non-claimant legal heir(s)",
                                      [src, "icici.annex4.title"], "Annex 4"))

    def claim_form(src):
        return _i("required", _d("claim_form", "Claim form duly filled in and signed by the claimant(s)",
                                 [src, "icici.annex2.title"], "Annex 2"))

    def lhc(src):
        return _d("legal_heir_certificate", "Legal Heir Certificate issued by a competent authority", [src])

    up = Branch(
        route="legal_heir_up_to_limit",
        conditions=_heir_conditions(0, balance("balance_up_to_threshold", "up to", "तक है")),
        checklist=[
            claim_form(bi),
            _i("required", _d("death_proof", "Death certificate of the deceased depositor(s)", [bi])),
            _i("required", _d("ovd", "Officially Valid Document of the claimant(s)", [bi])),
            _i("required", _d("indemnity_bond", "Bond of indemnity signed by the claimant(s)",
                              [bi, "icici.annex3.title"], "Annex 3")),
            disclaimer(bi),
            _i("required", _d("acknowledgement_receipt", "Acknowledgement Receipt for deposit accounts", [bi],
                              "Annex 10")),
            _i("required", lhc(bi),
               _d("independent_declaration",
                  "Declaration, regarding the legal heir(s) of the deceased depositor(s) by an independent person who "
                  "is well known to the family and is not a party to the claim", [bi, "icici.annex5.title"],
                  "Annex 5")),
        ],
        notes=[formality()],
        citations=_cites([bi, "rbi.287", "rbi.288"]),
    )
    above = Branch(
        route="legal_heir_above_limit",
        conditions=_heir_conditions(0, balance("balance_above_threshold", "above", "से अधिक है")),
        checklist=[
            claim_form(bii),
            _i("required", _d("death_proof", "Death certificate of the deceased depositor(s)", [bii])),
            _i("required", _d("ovd", "Officially Valid Document of the claimant(s)", [bii])),
            _i("required", _d("acknowledgement_receipt", "Acknowledgement Receipt for deposit accounts", [bii],
                              "Annex 10")),
        ],
        alternatives=[
            [_i("required", _d("succession_certificate", "Succession certificate", [bii]),
                _d("letter_of_administration", "Letter of Administration", [bii]),
                _d("court_order", "Court order", [bii]))],
            [
                _i("required", _d("indemnity_bond", "Bond of indemnity along with Surety",
                                  [bii, "icici.annex3.title"], "Annex 3")),
                disclaimer(bii),
                _i("required", lhc(bii),
                   _d("independent_declaration",
                      "Declaration/ Affidavit, sworn before a Notary Public/ Judge/ Judicial Magistrate regarding the "
                      "legal heir(s) of the deceased depositor, by an independent person",
                      [bii, "icici.annex5.title"], "Annex 5")),
            ],
        ],
        notes=[formality()],
        citations=_cites([bii, "rbi.290"]),
    )
    plan = AccountPlan(
        account_id="icici-fd", bank="icici", kind="term_deposit",
        threshold=_threshold(
            20_000_000, "bank_stated",
            "ICICI Bank states a threshold limit of ₹ 2 crores, up to which claims are settled on simplified "
            "documents.",
            "ICICI Bank ने सीमा ₹ 2 करोड़ तय की है; इस राशि तक के दावे सरल दस्तावेज़ों के आधार पर निपटाए जाते "
            "हैं।",
            ["icici.policy.3.1.1.b.threshold", bi]),
        branches=[up, above],
        notes=[
            _note(
                "threshold_boundary",
                "ICICI's policy lists simplified documents for amounts 'up to ₹ 2 crores' and a different set "
                "'above ₹ 2 crores', but its Annex 3 note says surety applies at '2 Crore and above'. At exactly "
                "₹ 2 crores these statements disagree, so both routes are shown. Confirm with the branch which one "
                "applies.",
                "ICICI की नीति में ₹ 2 करोड़ तक की राशि के लिए सरल दस्तावेज़ और ₹ 2 करोड़ से अधिक की राशि के लिए अलग "
                "दस्तावेज़ बताए गए हैं, पर उसके Annex 3 के नोट में जमानत 2 करोड़ और उससे अधिक की राशि पर लागू बताई गई "
                "है। ठीक ₹ 2 करोड़ पर ये कथन आपस में मेल नहीं खाते, इसलिए दोनों रास्ते दिखाए गए हैं। कौन-सा लागू "
                "होगा, यह शाखा से पूछ लें।",
                [bi, bii, surety]),
            _note(
                "term_deposit_premature",
                "RBI directs banks to put a clause in the account opening form allowing a term deposit to be closed "
                "early without penal charge on the depositor's death, even within the lock-in period. ICICI's policy "
                "says there is no penalty on premature withdrawal of a fixed deposit on account of deceased claim "
                "settlement.",
                "RBI के निर्देश के अनुसार बैंक खाता खोलने के फॉर्म में ऐसा खंड रखेंगे कि जमाकर्ता की मृत्यु पर सावधि "
                "जमा को लॉक-इन अवधि के भीतर भी बिना दंडात्मक शुल्क के समय से पहले बंद किया जा सकता है। ICICI की नीति "
                "कहती है कि जमाकर्ता की मृत्यु के बाद दावे के निपटान के कारण फिक्स्ड डिपॉज़िट की समय से पहले निकासी "
                "पर कोई दंड नहीं है।",
                ["rbi.296", "icici.policy.7.1.11"]),
        ],
    )
    return case, CaseResult(corpus_retrieved=corpus_retrieved(), plans=[plan], notes=[_policy_note(), _counter_note()])


# ---- the public face -------------------------------------------------------------------------------------------------

# Order matters: test_fixtures pins the three names, and the demo and the extras rely on all of them.
FIXTURES = {
    "two_banks_no_nominee": _two_banks(),
    "nominee_icici": _nominee_icici(),
    "icici_term_deposit_on_threshold": _icici_fd(),
}


def fixture_route(case):
    """Stand-in for the real engine (contract.models.RouteFn): the stored result for a fixture case, as a copy."""
    for stored, result in FIXTURES.values():  # ponytail: linear scan, three entries
        if case == stored:
            return result.model_copy(deep=True)
    raise NoFixture("no stored result for this case; the real engine answers other cases")


def generated_files():
    """{path relative to contract/: JSON text} for every file this module generates."""

    def dump(obj):
        return json.dumps(obj, indent=2, ensure_ascii=False) + "\n"

    files = {
        "case.schema.json": dump(Case.model_json_schema()),
        "result.schema.json": dump(CaseResult.model_json_schema(mode="serialization")),
        "doc_info.json": dump({key: info.model_dump(mode="json") for key, info in DOC_INFO.items()}),
    }
    for name, (case, result) in FIXTURES.items():
        files[f"fixtures/{name}.case.json"] = case.model_dump_json(indent=2) + "\n"
        files[f"fixtures/{name}.result.json"] = result.model_dump_json(indent=2) + "\n"
    return files


def write():
    """Write every generated file and delete any other fixtures/*.json, so a renamed fixture leaves nothing behind."""
    files = generated_files()
    (HERE / "fixtures").mkdir(exist_ok=True)
    for rel, text in files.items():
        (HERE / rel).write_text(text, encoding="utf-8", newline="\n")
    for stale in (HERE / "fixtures").glob("*.json"):
        if stale.relative_to(HERE).as_posix() not in files:
            stale.unlink()


if __name__ == "__main__":
    if sys.argv[1:] != ["--write"]:
        sys.exit("usage: python -m contract.fixtures --write")
    write()
