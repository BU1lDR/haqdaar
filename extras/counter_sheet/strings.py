"""The sheet's own words: headings, labels and fixed notices, in English and in Hindi.

The project owner, a first-language Hindi speaker, reviewed this Hindi on 25 November 2026; that is not an independent review.
The sheet still says on the page that its Hindi is a draft whenever it is printed in Hindi: that notice is not behind a flag, and the owner has not said it may go.
The engine's Hindi text, which the sheet also shows, was reviewed on 28 November 2026 (not an independent review).
Nothing in this file is a rule or a figure: those come only from the engine's result."""

# Proper names: shown as they are in either language. Plain text only, no logos.
BANKS = {"sbi": "State Bank of India", "hdfc": "HDFC Bank", "icici": "ICICI Bank"}

KINDS = {
    "savings": {"en": "Savings account", "hi": "बचत खाता"},
    "term_deposit": {"en": "Term deposit", "hi": "सावधि जमा"},
    "recurring_deposit": {"en": "Recurring deposit", "hi": "आवर्ती जमा"},
}

# One title per route in contract.models.Route, worded from the contract README's table and holding no figure.
ROUTE_TITLES = {
    "nominee_or_survivor": {"en": "Nominee or surviving holder", "hi": "नॉमिनी या जीवित खाताधारक"},
    "legal_heir_up_to_limit": {
        "en": "Legal heirs, amount up to the bank's limit",
        "hi": "कानूनी वारिस, राशि बैंक की सीमा तक",
    },
    "legal_heir_above_limit": {
        "en": "Legal heirs, amount above the bank's limit",
        "hi": "कानूनी वारिस, राशि बैंक की सीमा से अधिक",
    },
    "will_with_probate": {
        "en": "Will, with probate or Letter of Administration",
        "hi": "वसीयत, प्रोबेट या प्रशासन पत्र सहित",
    },
    "will_without_probate": {
        "en": "Will, without probate (at the bank's discretion)",
        "hi": "वसीयत, बिना प्रोबेट के (बैंक के विवेक पर)",
    },
    "disputed_or_restrained": {"en": "Contested claim or court order", "hi": "विवादित दावा या न्यायालय का आदेश"},
}

# A condition is met or unknown, never false (contract README): an unknown one is an open question for the branch.
STATUS = {
    "met": {"en": "Met", "hi": "शर्त पूरी"},
    "unknown": {"en": "Open question", "hi": "अभी तय नहीं"},
}

# How firmly a document is needed. "bank_may_ask" is never shown as a certainty (contract README).
NEED = {
    "required": {"en": "Required", "hi": "आवश्यक"},
    "if_applicable": {"en": "If it applies to you", "hi": "यदि आप पर लागू हो"},
    "bank_may_ask": {"en": "The bank may ask for this", "hi": "बैंक यह माँग सकता है"},
}

# Whose figure a threshold is (contract README): "rbi_floor" means the bank's document gives no figure, and the amount
# is only the lowest the limit can be under RBI's rule. It is never worded as the bank's own figure.
BASIS = {
    "bank_stated": {"en": "Limit stated by the bank", "hi": "बैंक द्वारा बताई गई सीमा"},
    "rbi_floor": {
        "en": "Lowest limit under RBI's rule (the bank's document gives no figure)",
        "hi": "RBI के नियम के अनुसार न्यूनतम सीमा (बैंक के दस्तावेज़ में कोई आँकड़ा नहीं दिया गया)",
    },
}

UI = {
    "en": {
        "title": "Claim checklist for the bank counter",
        "retrieved": "Source documents retrieved on",
        "path": "Decision path",
        "docs": "Documents to carry",
        "any_one": "Any one of:",
        "packages": "Plus one of these options",
        "option": "Option",
        "plan_notes": "Notes for this account",
        "branch_notes": "Notes",
        "case_notes": "Notes for all accounts",
        "based_on": "Based on:",
        "cites_word": "clauses",
        "clauses": "Clauses cited",
        "asof": "as of {date}",
        "undated": "no date on the document; retrieved on {date}",
        "no_hi": "(Hindi not available)",
        "draft": "Draft: the Hindi on this page has not been reviewed. Document names are the bank's own English words.",
        "policy_fallback": (
            "This is guidance drawn from the documents retrieved on the date shown. It is not legal advice, "
            "and the bank's current policy governs."
        ),
    },
    "hi": {
        "title": "बैंक काउंटर के लिए दावा-सूची",
        "retrieved": "स्रोत दस्तावेज़ प्राप्त करने की तारीख",
        "path": "निर्णय की शर्तें",
        "docs": "साथ ले जाने के दस्तावेज़",
        "any_one": "इनमें से कोई एक:",
        "packages": "साथ में इनमें से कोई एक विकल्प",
        "option": "विकल्प",
        "plan_notes": "इस खाते के लिए टिप्पणियाँ",
        "branch_notes": "टिप्पणियाँ",
        "case_notes": "सभी खातों के लिए टिप्पणियाँ",
        "based_on": "आधार:",
        "cites_word": "खंड",
        "clauses": "उद्धृत खंड",
        "asof": "{date} की स्थिति के अनुसार",
        "undated": "दस्तावेज़ पर तारीख नहीं; {date} को प्राप्त",
        "no_hi": "(हिंदी उपलब्ध नहीं)",
        "draft": "मसौदा: इस पेज की हिंदी की अभी समीक्षा नहीं हुई है। दस्तावेज़ों के अंग्रेज़ी नाम बैंक के अपने शब्द हैं।",
        "policy_fallback": (
            "यह ऊपर दी गई तारीख को प्राप्त स्रोत दस्तावेज़ों पर आधारित मार्गदर्शन है, कानूनी सलाह नहीं। "
            "बैंक की मौजूदा नीति ही मान्य है।"
        ),
    },
}
