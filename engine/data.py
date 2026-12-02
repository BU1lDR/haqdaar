"""What the sources say, as data: document lists, limits and passage ids. ASCII only; the words people read are in texts.json.

In a passage id, {p} is the bank's own prefix (SBI and HDFC print the same forms under their own ids) and {r} is the RBI
paragraph the document list rests on. A document is (DocKey, the source's own name for it, form label or None, passage ids).
A checklist item is (need, document ids...); several documents in one item means any one will do.
"""

SBI_HDFC_DOCS = {
    "claim_form": ("claim_form", "Application Form for Settlement of Claim in Deposit Accounts", "Annex I-B",
                   ("{p}.i-b.title", "{r}")),
    "death_proof": ("death_proof", "Death certificate (of deceased customer)", None, ("{p}.i-b.6", "{r}")),
    "ovd": ("ovd", "Officially Valid Document", None, ("{p}.i-b.6", "{r}")),
    "indemnity": ("indemnity_bond", "Bond of indemnity signed by Claimant(s)", "Annex I-C",
                  ("{p}.i-b.6", "{p}.i-c.title", "{r}")),
    "surety": ("surety_bond", "Bond of indemnity/ surety signed by Third Party(ies)", "Annex I-C",
               ("{p}.i-b.6", "{p}.i-c.title", "{p}.i-c.fn", "{r}")),
    "disclaimer": ("disclaimer", "Letter of disclaimer/ no objection from non-claimant legal heir(s)", "Annex I-D",
                   ("{p}.i-b.6", "{p}.i-d.title", "{r}")),
    "lhc": ("legal_heir_certificate", "Legal Heir Certificate", None, ("{p}.i-b.6", "{r}")),
    "declaration": ("independent_declaration",
                    "Declaration/ Affidavit from an independent person regarding the legal heir(s) of the deceased "
                    "customer", "Annex I-E", ("{p}.i-b.6", "{p}.i-e.title", "{r}")),
    "succession": ("succession_certificate", "Succession Certificate", None, ("{p}.i-b.6", "{r}")),
}

SBI_HDFC_NOMINEE_DOCS = {  # Annex I-A, the form for "cases with Nomination or Joint Account with survivorship clause"; {r} is rbi.286
    "claim_form": ("claim_form", "Application Form for Settlement of Claim in Deposit Accounts", "Annex I-A",
                   ("{p}.i-a.title", "{r}")),
    "death_proof": ("death_proof", "Death certificate (of deceased customer)", None, ("{p}.i-a.6", "{r}")),
    "ovd": ("ovd", "Officially Valid Document", None, ("{p}.i-a.6", "{r}")),
}

_PROOF = {  # what a contested claim is settled on in the bank's own words (Annex I-B note 2); any one of the two
    "probate": ("probate", "Probate of the Will", None, ("{p}.i-b.note2",)),
    "court_order": ("court_order", "Order/ Decree from Competent Court", None, ("{p}.i-b.note2",)),
}  # RBI para 293 also names a Letter of Administration and a Succession Certificate: see the sources_differ note below

SBI_HDFC_WILL_DOCS = {  # RBI 291: the three papers of para 288(1)-(3) plus a probate or a Letter of Administration; RBI 292:
    # a bank that acts on a will without probate also calls for 288(4) and 288(5). The names are the ones of Annex I-B, para 6.
    "claim_form": ("claim_form", "Application Form for Settlement of Claim in Deposit Accounts", "Annex I-B",
                   ("{p}.i-b.title", "rbi.291", "rbi.288")),
    "death_proof": ("death_proof", "Death certificate (of deceased customer)", None, ("{p}.i-b.6", "rbi.291", "rbi.288")),
    "ovd": ("ovd", "Officially Valid Document", None, ("{p}.i-b.6", "rbi.291", "rbi.288")),
    "probate": ("probate", "Probate of Will", None, ("{p}.i-b.6", "rbi.291")),
    "letter": ("letter_of_administration", "Letter of Administration", None, ("{p}.i-b.6", "rbi.291")),
    "will": ("will_copy", "Will", None, ("{p}.i-b.4.3", "rbi.292")),
    "indemnity": ("indemnity_bond", "Bond of indemnity signed by Claimant(s)", "Annex I-C",
                  ("{p}.i-b.6", "{p}.i-c.title", "rbi.292", "rbi.288")),
    "disclaimer": ("disclaimer", "Letter of disclaimer/ no objection from non-claimant legal heir(s)", "Annex I-D",
                   ("{p}.i-b.6", "{p}.i-d.title", "rbi.292", "rbi.288")),
}

_BI, _BII = "icici.policy.3.1.1.b.i", "icici.policy.3.1.1.b.ii"
_NOM_DOCS, _NOM_ROUTE = "icici.policy.3.1.1.a.docs", "icici.policy.3.1.1.a.i-iii"

ICICI_UP_DOCS = {  # policy 3.1.1(b)(i): amounts up to the limit
    "claim_form": ("claim_form", "Claim form duly filled in and signed by the claimant(s)", "Annex 2",
                   (_BI, "icici.annex2.title")),
    "death_proof": ("death_proof", "Death certificate of the deceased depositor(s)", None, (_BI,)),
    "ovd": ("ovd", "Officially Valid Document of the claimant(s)", None, (_BI,)),
    "indemnity": ("indemnity_bond", "Bond of indemnity signed by the claimant(s)", "Annex 3",
                  (_BI, "icici.annex3.title")),
    "disclaimer": ("disclaimer", "Letter of disclaimer/ no objection from non-claimant legal heir(s)", "Annex 4",
                   (_BI, "icici.annex4.title")),
    "receipt": ("acknowledgement_receipt", "Acknowledgement Receipt for deposit accounts", "Annex 10", (_BI,)),
    "lhc": ("legal_heir_certificate", "Legal Heir Certificate issued by a competent authority", None, (_BI,)),
    "declaration": ("independent_declaration",
                    "Declaration, regarding the legal heir(s) of the deceased depositor(s) by an independent person "
                    "who is well known to the family and is not a party to the claim", "Annex 5",
                    (_BI, "icici.annex5.title")),
}

ICICI_ABOVE_DOCS = {  # policy 3.1.1(b)(ii): amounts above the limit
    "claim_form": ("claim_form", "Claim form duly filled in and signed by the claimant(s)", "Annex 2",
                   (_BII, "icici.annex2.title")),
    "death_proof": ("death_proof", "Death certificate of the deceased depositor(s)", None, (_BII,)),
    "ovd": ("ovd", "Officially Valid Document of the claimant(s)", None, (_BII,)),
    "receipt": ("acknowledgement_receipt", "Acknowledgement Receipt for deposit accounts", "Annex 10", (_BII,)),
    "succession": ("succession_certificate", "Succession certificate", None, (_BII,)),
    "letter": ("letter_of_administration", "Letter of Administration", None, (_BII,)),
    "court_order": ("court_order", "Court order", None, (_BII,)),
    "indemnity": ("indemnity_bond", "Bond of indemnity along with Surety", "Annex 3", (_BII, "icici.annex3.title")),
    "disclaimer": ("disclaimer", "Letter of disclaimer/ no objection from non-claimant legal heir(s)", "Annex 4",
                   (_BII, "icici.annex4.title")),
    "lhc": ("legal_heir_certificate", "Legal Heir Certificate issued by a competent authority", None, (_BII,)),
    "declaration": ("independent_declaration",
                    "Declaration/ Affidavit, sworn before a Notary Public/ Judge/ Judicial Magistrate regarding the "
                    "legal heir(s) of the deceased depositor, by an independent person", "Annex 5",
                    (_BII, "icici.annex5.title")),
}

ICICI_NOMINEE_DOCS = {  # policy 3.1.1(a): the nominee or survivor
    "claim_form": ("claim_form", "Claim form duly signed by the nominee(s)", "Annex 1",
                   (_NOM_DOCS, "icici.annex1.title")),
    "death_proof": ("death_proof", "Death certificate of the deceased depositor(s)", None, (_NOM_DOCS,)),
    "ovd": ("ovd", "Officially Valid Document of the nominee/ survivor", None, (_NOM_DOCS,)),
    "receipt": ("acknowledgement_receipt", "Acknowledgement Receipt for deposit accounts", "Annex 10", (_NOM_DOCS,)),
}

_D = "icici.policy.3.1.1.d"
ICICI_DISPUTE_DOCS = {  # policy 3.1.1(d): a dispute among the heirs, or a court order restraining payment
    "claim_form": ("claim_form", "Claim form duly filled in and signed by the claimant(s)", "Annex 2",
                   (_D, "icici.annex2.title")),
    "death_proof": ("death_proof", "Death certificate of the deceased depositor(s)", None, (_D,)),
    "ovd": ("ovd", "Officially Valid Document of the claimant(s)", None, (_D,)),
    "probate": ("probate", "Probate WILL", None, (_D,)),
    "succession": ("succession_certificate", "Succession certificate", None, (_D,)),
    "letter": ("letter_of_administration", "Letter of Administration", None, (_D,)),
    "court_order": ("court_order", "Court order", None, (_D,)),
    "receipt": ("acknowledgement_receipt", "Acknowledgement Receipt for deposit accounts", "Annex 10", (_D,)),
}

_C, _SET2A = "icici.policy.3.1.1.c", "icici.annex2.set2.a"
ICICI_WILL_DOCS = {  # policy 3.1.1(c): a Will without dispute; Annex 2, Set 2 A names the court papers that go with a probate
    "claim_form": ("claim_form", "Claim form duly filled in and signed by the claimant(s)", "Annex 2",
                   (_C, "icici.annex2.title")),
    "will": ("will_copy", "WILL copy", None, (_C,)),
    "death_proof": ("death_proof", "Death certificate of the deceased depositor(s)", None, (_C,)),
    "ovd": ("ovd", "Officially Valid Document of the claimant(s)", None, (_C,)),
    "indemnity": ("indemnity_bond", "Bond of indemnity signed by the claimant(s)", "Annex 3", (_C, "icici.annex3.title")),
    "disclaimer": ("disclaimer", "Letter of disclaimer/ no objection from non-claimant legal heir(s)", "Annex 4",
                   (_C, "icici.annex4.title")),
    "receipt": ("acknowledgement_receipt", "Acknowledgement Receipt for deposit accounts", "Annex 10", (_C,)),
    "probate": ("probate", "Probate", None, (_SET2A,)),
    "succession": ("succession_certificate", "Succession Certificate", None, (_SET2A,)),
    "letter": ("letter_of_administration", "Letter of Administration", None, (_SET2A,)),
    "court_order": ("court_order", "Court Order", None, (_SET2A,)),
}

_STAMP = ("{p}.i-c.title", "{p}.i-d.title", "{p}.i-e.title", "{p}.i-e.fn")
_ICICI_STAMP = ("icici.annex3.title", "icici.annex4.title", "icici.annex5.title")

# What the sources say a legal heir's claim rests on (RBI para 287): condition key -> (text id, passage ids).
HEIR_CONDS = {
    "no_nomination": ("cond.no_nomination", ("rbi.287",)),
    "no_will": ("cond.no_will", ("rbi.287",)),
    "no_contest": ("cond.no_contest", ("rbi.287",)),
    "no_restraining_order": ("cond.no_restraining_order", ("rbi.287",)),
}

# Per bank and route: the documents, the conditions (key -> text id, passage ids), checklist, alternatives (each a package
# of items), notes (kind, text id, passage ids), branch citations and, for the two legal-heir routes, the passages the
# balance condition cites. "r" fills {r}.
SBI_HDFC_SPECS = {
    "nominee_or_survivor": {
        "docs": SBI_HDFC_NOMINEE_DOCS, "r": "rbi.286",
        "conds": {"nominee_registered": ("cond.nominee.nominee_registered", ("rbi.284", "{p}.i-a.title")),
                  "claimant_is_nominee": ("cond.nominee.claimant_is_nominee", ("{p}.i-a.decl",)),
                  "no_restraining_order": ("cond.nominee.no_restraining_order", ("rbi.284",))},
        "checklist": [("required", "claim_form"), ("required", "death_proof"), ("required", "ovd")],
        "alternatives": [],
        "notes": [("nominee_trustee", "note.nominee_trustee", ("rbi.284",)),
                  ("nominee_any_amount", "note.nominee_any_amount", ("rbi.286",))],
        "cites": ("rbi.284", "rbi.286", "{p}.i-a.title"),
    },
    "legal_heir_up_to_limit": {
        "docs": SBI_HDFC_DOCS, "r": "rbi.288", "conds": HEIR_CONDS,
        "checklist": [("required", "claim_form"), ("required", "death_proof"), ("required", "ovd"),
                      ("required", "indemnity"), ("if_applicable", "disclaimer"), ("required", "lhc", "declaration")],
        "alternatives": [],
        "notes": [("document_formality", "note.formality_up", _STAMP)],
        "cites": ("rbi.287", "rbi.288", "{p}.i-b.title"),
        "balance_cites": ("rbi.287", "rbi.288"),
    },
    "legal_heir_above_limit": {
        "docs": SBI_HDFC_DOCS, "r": "rbi.290", "conds": HEIR_CONDS,
        "checklist": [("required", "claim_form"), ("required", "death_proof"), ("required", "ovd"),
                      ("bank_may_ask", "surety")],
        "alternatives": [[("required", "succession")],
                         [("required", "indemnity"), ("if_applicable", "disclaimer"),
                          ("required", "lhc", "declaration")]],
        "notes": [("not_stated", "note.rbi290_two_readings", ("rbi.290",)),
                  ("document_formality", "note.formality_above",
                   ("{p}.i-e.fn", "{p}.i-c.title", "{p}.i-d.title", "{p}.i-e.title"))],
        "cites": ("rbi.290", "{p}.i-b.title"),
        "balance_cites": ("rbi.290",),
    },
    "disputed_or_restrained": {
        "docs": {**SBI_HDFC_DOCS, **_PROOF}, "r": "rbi.288",
        "conds": {"no_nomination": ("cond.no_nomination", ("rbi.286",)),
                  "contest": ("cond.dispute.contest", ("rbi.293", "{p}.i-b.note2")),
                  "court_order": ("cond.dispute.court_order", ("rbi.293",))},
        "checklist": [("required", "claim_form"), ("required", "death_proof"), ("required", "ovd"),
                      ("required", "probate", "court_order")],
        "alternatives": [],
        "notes": [("sources_differ", "note.dispute_papers_differ", ("rbi.293", "{p}.i-b.note2"))],
        "cites": ("rbi.293", "{p}.i-b.note2"),
    },
    "will_with_probate": {  # RBI 291; the bank's own list is Annex I-B, para 6
        "docs": SBI_HDFC_WILL_DOCS, "r": "",
        "conds": {"no_nomination": ("cond.no_nomination", ("{p}.i-b.title",)),
                  "will_exists": ("cond.will.exists", ("{p}.i-b.4.3",)),
                  "will_probated": ("cond.will.probated", ("{p}.i-b.4.3", "rbi.291")),
                  "no_contest": ("cond.no_contest", ("{p}.i-b.4.2", "rbi.293")),
                  "no_restraining_order": ("cond.no_restraining_order", ("rbi.293",))},
        "checklist": [("required", "claim_form"), ("required", "death_proof"), ("required", "ovd"),
                      ("required", "probate", "letter")],
        "alternatives": [],
        "notes": [("not_stated", "note.will_beneficiary", ("rbi.291",))],
        "cites": ("rbi.291", "{p}.i-b.title"),
    },
    "will_without_probate": {  # RBI 292: the bank's discretion; Annex I-B, para 4.3 has the option for a will not probated
        "docs": SBI_HDFC_WILL_DOCS, "r": "",
        "conds": {"no_nomination": ("cond.no_nomination", ("{p}.i-b.title",)),
                  "will_exists": ("cond.will.exists", ("{p}.i-b.4.3",)),
                  "will_not_probated": ("cond.will.not_probated", ("{p}.i-b.4.3", "rbi.292")),
                  "no_contest": ("cond.no_contest", ("{p}.i-b.4.2", "rbi.292")),
                  "no_restraining_order": ("cond.no_restraining_order", ("rbi.293",))},
        "checklist": [("required", "claim_form"), ("required", "death_proof"), ("required", "ovd"),
                      ("required", "will"), ("required", "indemnity"), ("if_applicable", "disclaimer")],
        "alternatives": [],
        "notes": [("not_stated", "note.will_discretion", ("rbi.292",)),
                  ("not_stated", "note.will_third_party", ("{p}.i-b.note2",)),
                  ("not_stated", "note.will_beneficiary", ("rbi.291",)),
                  ("document_formality", "note.will_formality", ("{p}.i-c.title", "{p}.i-d.title"))],
        "cites": ("rbi.292", "{p}.i-b.4.3"),
    },
}
# A joint account's surviving holder. RBI paras 284 to 286 name the nominee and the survivor side by side and Annex I-A is the
# form of both, so the forms, papers and cites are the nominee's; the conditions and the first note are the survivor's own.
SBI_HDFC_SPECS["survivor"] = {
    **SBI_HDFC_SPECS["nominee_or_survivor"],
    "conds": {"joint_survivorship": ("cond.survivor.survivorship", ("rbi.284", "{p}.i-a.title")),
              "claimant_is_survivor": ("cond.survivor.claimant_is_survivor", ("{p}.i-a.decl",)),
              "no_restraining_order": ("cond.nominee.no_restraining_order", ("rbi.284",))},
    "notes": [("nominee_trustee", "note.survivor_trustee", ("rbi.284",)),
              ("nominee_any_amount", "note.nominee_any_amount", ("rbi.286",))],
}

ICICI_SPECS = {
    "nominee_or_survivor": {
        "docs": ICICI_NOMINEE_DOCS, "r": "",
        "conds": {"nominee_registered": ("cond.nominee.nominee_registered", (_NOM_ROUTE,)),
                  "claimant_is_nominee": ("cond.nominee.claimant_is_nominee", (_NOM_ROUTE,)),
                  "no_restraining_order": ("cond.nominee.no_restraining_order", ("rbi.284",))},
        "checklist": [("required", "claim_form"), ("required", "death_proof"), ("required", "ovd"),
                      ("required", "receipt")],
        "alternatives": [],
        "notes": [("nominee_trustee", "note.nominee_trustee", ("rbi.284",)),
                  ("nominee_any_amount", "note.nominee_any_amount", ("rbi.286",))],
        "cites": (_NOM_ROUTE, "rbi.286", _NOM_DOCS),
    },
    "legal_heir_up_to_limit": {
        "docs": ICICI_UP_DOCS, "r": "", "conds": HEIR_CONDS,
        "checklist": [("required", "claim_form"), ("required", "death_proof"), ("required", "ovd"),
                      ("required", "indemnity"), ("if_applicable", "disclaimer"), ("required", "receipt"),
                      ("required", "lhc", "declaration")],
        "alternatives": [],
        "notes": [("document_formality", "note.formality_icici", _ICICI_STAMP)],
        "cites": (_BI, "rbi.287", "rbi.288"),
        "balance_cites": (_BI, "rbi.287"),
    },
    "legal_heir_above_limit": {
        "docs": ICICI_ABOVE_DOCS, "r": "", "conds": HEIR_CONDS,
        "checklist": [("required", "claim_form"), ("required", "death_proof"), ("required", "ovd"),
                      ("required", "receipt")],
        "alternatives": [[("required", "succession", "letter", "court_order")],
                         [("required", "indemnity"), ("if_applicable", "disclaimer"),
                          ("required", "lhc", "declaration")]],
        "notes": [("document_formality", "note.formality_icici", _ICICI_STAMP)],
        "cites": (_BII, "rbi.290"),
        "balance_cites": (_BII, "rbi.290"),
    },
    "disputed_or_restrained": {
        "docs": ICICI_DISPUTE_DOCS, "r": "",
        "conds": {"no_nomination": ("cond.no_nomination", ("rbi.286",)),
                  "contest": ("cond.dispute.contest", (_D,)),
                  "court_order": ("cond.dispute.court_order", (_D,))},
        "checklist": [("required", "claim_form"), ("required", "death_proof"), ("required", "ovd"),
                      ("required", "probate", "succession", "letter", "court_order"), ("required", "receipt")],
        "alternatives": [],
        "notes": [],
        "cites": (_D, "rbi.293"),
    },
    "will_with_probate": {  # Annex 2, Set 2 A names the court papers; read as 'instead of' the will copy, the bond, the letter
        "docs": ICICI_WILL_DOCS, "r": "",
        "conds": {"no_nomination": ("cond.no_nomination", ("icici.annex2.title",)),
                  "will_exists": ("cond.will.exists", (_C,)),
                  "will_probated": ("cond.will.probated", (_SET2A,)),
                  "no_contest": ("cond.no_contest", (_C,)),
                  "no_restraining_order": ("cond.no_restraining_order", ("rbi.293",))},
        "checklist": [("required", "claim_form"), ("required", "death_proof"), ("required", "ovd"),
                      ("required", "probate", "succession", "letter", "court_order"), ("required", "receipt")],
        "alternatives": [],
        "notes": [("not_stated", "note.will_icici_layout", (_SET2A,)),
                  ("not_stated", "note.will_beneficiary", ("rbi.291",))],
        "cites": (_SET2A, "rbi.291"),
    },
    "will_without_probate": {  # policy 3.1.1(c), in the bank's own order
        "docs": ICICI_WILL_DOCS, "r": "",
        "conds": {"no_nomination": ("cond.no_nomination", ("icici.annex2.title",)),
                  "will_exists": ("cond.will.exists", (_C,)),
                  "will_not_probated": ("cond.will.not_probated", (_C, _SET2A)),
                  "no_contest": ("cond.no_contest", (_C,)),
                  "no_restraining_order": ("cond.no_restraining_order", ("rbi.293",))},
        "checklist": [("required", "claim_form"), ("required", "will"), ("required", "death_proof"), ("required", "ovd"),
                      ("required", "indemnity"), ("if_applicable", "disclaimer"), ("required", "receipt")],
        "alternatives": [],
        "notes": [("not_stated", "note.will_discretion", ("rbi.292",)),
                  ("not_stated", "note.will_third_party", ("icici.annex2.note2",)),
                  ("not_stated", "note.will_beneficiary", ("rbi.291",)),
                  ("document_formality", "note.will_formality", ("icici.annex3.title", "icici.annex4.title"))],
        "cites": (_C, "rbi.292"),
    },
}
ICICI_SPECS["survivor"] = {  # as for SBI and HDFC; policy 3.1.1(a)(ii) is the passage that pays the surviving depositor
    **ICICI_SPECS["nominee_or_survivor"],
    "conds": {"joint_survivorship": ("cond.survivor.survivorship", (_NOM_ROUTE,)),
              "claimant_is_survivor": ("cond.survivor.claimant_is_survivor", (_NOM_ROUTE,)),
              "no_restraining_order": ("cond.nominee.no_restraining_order", ("rbi.284",))},
    "notes": [("nominee_trustee", "note.survivor_trustee", ("rbi.284",)),
              ("nominee_any_amount", "note.nominee_any_amount", ("rbi.286",))],
}

# threshold: (rupees, basis, text id, passage ids). "boundary": the condition text kind and the note shown when the balance
# range has the limit as an end. "premature": the note on closing a term deposit early; "joint_premature": the note a joint
# term deposit gets after it (note kind, text id, passage ids).
BANKS = {
    "sbi": {
        "prefix": "sbi", "specs": SBI_HDFC_SPECS,
        "threshold": (1_500_000, "bank_stated", "threshold.sbi", ("sbi.i-b.office-use", "rbi.283")),
        "boundary": ("boundary_rbi", "note.rbi_threshold_boundary", ("rbi.287", "rbi.288", "rbi.290")),
        "not_stated": None,
        "premature": ("note.term_deposit_premature_rbi", ("rbi.296",)),
        "joint_premature": ("joint_term_deposit_consent", "note.joint_term_deposit_consent", ("rbi.297",)),
    },
    "hdfc": {
        "prefix": "hdfc", "specs": SBI_HDFC_SPECS,
        "threshold": (1_500_000, "rbi_floor", "threshold.hdfc", ("hdfc.policy.5.i.d", "rbi.283")),
        "boundary": None,
        "not_stated": ("note.hdfc_threshold_not_stated", ("hdfc.policy.5.i.d",)),
        "premature": ("note.term_deposit_premature_rbi", ("rbi.296",)),
        "joint_premature": ("sources_differ", "note.joint_term_deposit_hdfc", ("rbi.297", "hdfc.policy.5.i.h")),
    },
    "icici": {
        "prefix": "", "specs": ICICI_SPECS,
        "threshold": (20_000_000, "bank_stated", "threshold.icici", ("icici.policy.3.1.1.b.threshold", _BI)),
        "boundary": ("boundary", "note.icici_threshold_boundary", (_BI, _BII, "icici.annex3.surety-note")),
        "not_stated": None,
        "premature": ("note.term_deposit_premature_icici", ("rbi.296", "icici.policy.7.1.11")),
        "joint_premature": ("joint_term_deposit_consent", "note.joint_term_deposit_consent",
                            ("rbi.297", "icici.policy.3.1.1.a.iv")),
    },
}

# The facts a route rests on: (condition key, where the fact sits in the case, the value that meets it). A known value
# other than that one rules the route out; "unknown" keeps it, shown as unknown. Routes are in the order a plan shows them.
_HEIR_GATES = (
    ("no_nomination", "/accounts/{i}/nominee", "no"),
    ("no_will", "/will", "no"),
    ("no_contest", "/dispute", "no"),
    ("no_restraining_order", "/restraining_order", "no"),
)
GATES = {
    "nominee_or_survivor": (
        ("nominee_registered", "/accounts/{i}/nominee", "yes"),
        ("claimant_is_nominee", "/claimant_role", "nominee"),
        ("no_restraining_order", "/restraining_order", "no"),
    ),
    "legal_heir_up_to_limit": _HEIR_GATES,
    "legal_heir_above_limit": _HEIR_GATES,
    "will_with_probate": (  # a will leaves no legal-heir route (no_will) and no limit: the will, not the balance, decides
        ("no_nomination", "/accounts/{i}/nominee", "no"),
        ("will_exists", "/will", "yes"),
        ("will_probated", "/will_probated", "yes"),
        ("no_contest", "/dispute", "no"),
        ("no_restraining_order", "/restraining_order", "no"),
    ),
    "will_without_probate": (
        ("no_nomination", "/accounts/{i}/nominee", "no"),
        ("will_exists", "/will", "yes"),
        ("will_not_probated", "/will_probated", "no"),
        ("no_contest", "/dispute", "no"),
        ("no_restraining_order", "/restraining_order", "no"),
    ),
    "disputed_or_restrained": (("no_nomination", "/accounts/{i}/nominee", "no"),),
}
# A joint account has the one route, for its surviving holder; a will, a dispute or a large balance do not add another
# (RBI 286: no legal paper whatever the amount). It shares the route key of the nominee's route and the forms of its spec.
SURVIVOR_GATES = (
    ("joint_survivorship", "/accounts/{i}/survivorship", "yes"),
    ("claimant_is_survivor", "/claimant_role", "surviving_holder"),
    ("no_restraining_order", "/restraining_order", "no"),
)
# A route that needs only one of several facts: (condition key, where the fact sits). Every one the case does not rule
# out (the value is not "no") is shown, "met" on a "yes" and "unknown" otherwise; the route goes when none is left.
ANY_OF = {"disputed_or_restrained": (("contest", "/dispute"), ("court_order", "/restraining_order"))}

# The two routes that depend on the balance, and the key of the condition that says so.
BALANCE_KEYS = {
    "legal_heir_up_to_limit": "balance_up_to_threshold",
    "legal_heir_above_limit": "balance_above_threshold",
}

OUT_OF_SCOPE_WORDS = {  # (English, Hindi)
    "current_account": ("current accounts", "चालू खाते"), "locker": ("lockers", "लॉकर"),
    "safe_custody": ("articles in safe custody", "सुरक्षित अभिरक्षा में रखी वस्तुएँ"),
    "loan": ("loans", "ऋण"), "other": ("other products", "अन्य उत्पाद"),
}
