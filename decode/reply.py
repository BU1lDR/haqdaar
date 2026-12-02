"""The draft reply to a bank's letter: a fixed template around the letter's own words and the corpus's own citations.

No model writes any of it. It asks the bank to say in writing which rule applies and what to send; it never says the
bank is wrong and gives no time limit. ASCII only. The blanks in brackets are for the family to fill in.
"""
from decode.models import Request

BANK_NAMES = {"sbi": "State Bank of India", "hdfc": "HDFC Bank", "icici": "ICICI Bank"}


def draft(bank: str, requests: list[Request]) -> str:
    if not requests:
        return ""
    lines = ["To,", "The Branch Manager,", BANK_NAMES[bank], "[Branch name and address]", "",
             "Date: [date]", "",
             "Subject: Reply to your letter [date or reference number of your letter]", "",
             "Respected Sir or Madam,", "",
             "I have received your letter. I reply to each point in it below.", ""]
    for n, r in enumerate(requests, 1):
        lines.append(f'{n}. Your letter asks for: "{r.quote}"')
        if r.passages:
            names = "; ".join(f"{p.citation.source_title}, {p.citation.locator}" for p in r.passages)
            lines += [f"   These documents deal with it: {names}.",
                      "   Please tell me in writing whether they apply to my claim and what exactly I should send."]
        else:
            lines += ["   I could not find this in the bank's claim settlement documents or the RBI directions that I checked.",
                      "   Please tell me in writing which rule asks for it."]
        lines.append("")
    lines += ["Please send me the complete list of what is still needed in one letter, so that I can send everything together.",
              "", "Yours faithfully,", "[Your name]", "[Your relationship to the deceased account holder]", "[Phone number]"]
    return "\n".join(lines)
