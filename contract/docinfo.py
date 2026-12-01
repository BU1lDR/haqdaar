"""Plain-language labels for the closed set of document types.

The Hindi is the author's. The author, a first-language Hindi speaker, reviewed every label on 30 Nov 2026 (not an independent review), so hi_reviewed is true for each.
A label that changes goes back to hi_reviewed=False until it is reviewed again.
A label is not a bank's wording: the bank's own name for a document is Doc.name.
"""
from contract.models import DocInfo, DocKey, Text

DOC_INFO: dict[DocKey, DocInfo] = {
    "claim_form": DocInfo(label=Text(en="Claim form", hi="दावा फॉर्म"), hi_reviewed=True),
    "death_proof": DocInfo(label=Text(en="Death certificate", hi="मृत्यु प्रमाण पत्र"), hi_reviewed=True),
    "ovd": DocInfo(label=Text(en="Identity and address proof (Officially Valid Document)", hi="पहचान और पते का प्रमाण (आधिकारिक रूप से वैध दस्तावेज़)"), hi_reviewed=True),
    "indemnity_bond": DocInfo(label=Text(en="Bond of indemnity", hi="क्षतिपूर्ति बंधपत्र"), hi_reviewed=True),
    "surety_bond": DocInfo(label=Text(en="Bond of surety from a third party", hi="किसी तीसरे व्यक्ति का ज़मानती बंधपत्र"), hi_reviewed=True),
    "disclaimer": DocInfo(label=Text(en="Letter of disclaimer / no objection from other legal heirs", hi="अन्य कानूनी वारिसों का दावा छोड़ने का पत्र या अनापत्ति पत्र"), hi_reviewed=True),
    "legal_heir_certificate": DocInfo(label=Text(en="Legal Heir Certificate", hi="कानूनी वारिस प्रमाण पत्र"), hi_reviewed=True),
    "independent_declaration": DocInfo(label=Text(en="Declaration or affidavit about the legal heirs by an independent person", hi="कानूनी वारिसों के बारे में किसी स्वतंत्र व्यक्ति का घोषणा पत्र या शपथ पत्र"), hi_reviewed=True),
    "succession_certificate": DocInfo(label=Text(en="Succession Certificate", hi="उत्तराधिकार प्रमाण पत्र"), hi_reviewed=True),
    "probate": DocInfo(label=Text(en="Probate of the Will", hi="वसीयत का प्रोबेट"), hi_reviewed=True),
    "letter_of_administration": DocInfo(label=Text(en="Letter of Administration", hi="प्रशासन पत्र (लेटर ऑफ एडमिनिस्ट्रेशन)"), hi_reviewed=True),
    "court_order": DocInfo(label=Text(en="Court order or decree", hi="न्यायालय का आदेश या डिक्री"), hi_reviewed=True),
    "will_copy": DocInfo(label=Text(en="Copy of the Will", hi="वसीयत की प्रति"), hi_reviewed=True),
    "acknowledgement_receipt": DocInfo(label=Text(en="Acknowledgement receipt for deposit accounts", hi="जमा खातों की पावती रसीद"), hi_reviewed=True),
}
