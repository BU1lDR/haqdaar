"""What the copilot accepts from a person. `clean` turns what was typed into one line of plain text, or refuses it.
`personal_data` says whether that line has the shape of an identifier the copilot should never be sent: an account number, an
Aadhaar number, a mobile number or a PAN. It is a screen and not a guarantee: a name, or a number spelled out in words, passes."""
import re
import unicodedata

_JOINERS = "\u200c\u200d"  # Hindi conjuncts need these two, so they are the only invisible characters let through
_NO_JOINERS = str.maketrans("", "", _JOINERS)
_UNSEEN = {"Cc", "Cf", "Cs"}  # control, invisible-format and lone-surrogate characters


def digits(text):
    """Every digit written 0-9. `isdecimal`, not `isdigit`: a superscript or a circled number is left as it is."""
    return "".join(str(int(c)) if c.isdecimal() else c for c in text)


def clean(text, limit):
    """`text` as one line: whitespace of every kind is one space, the ends are trimmed and digits are 0-9. Nothing else is
    changed, not even to a composed form, and `<` and `>` stay (the page shows text as text). Raises ValueError, never
    quoting the text, for a control or invisible character, a blank line, or more than `limit` characters once cleaned."""
    text = " ".join(text.split())  # first, so the line and paragraph separators and the controls that are spaces never reach the check
    if any(unicodedata.category(c) in _UNSEEN and c not in _JOINERS for c in text):
        raise ValueError("plain text only: no control or invisible characters")
    text = digits(text)
    if not text.translate(_NO_JOINERS).strip():
        raise ValueError("must not be blank")
    if len(text) > limit:
        raise ValueError(f"must be at most {limit} characters")
    return text


# Lookarounds and not `\b`: "ref1234 5678 9012" and "x123456789y" still count.
_IDENTIFIERS = re.compile(
    r"[0-9]{9,}"                                                # an account number, or any run of nine digits or more
    r"|(?<![0-9])[0-9]{4}[ -][0-9]{4}[ -][0-9]{4}(?![0-9])"     # an Aadhaar number: three groups of four digits
    r"|(?<![0-9])[6-9][0-9]{4}[ -][0-9]{5}(?![0-9])"            # a mobile number: two groups of five, the first starting 6 to 9
    r"|(?<![A-Za-z])[A-Za-z]{5}[0-9]{4}[A-Za-z](?![A-Za-z])"    # a PAN: five letters, four digits, a letter
)


def personal_data(text):
    """Whether `text` holds something shaped like one of those identifiers. A 9-digit amount typed without commas is one."""
    return _IDENTIFIERS.search(digits(text)) is not None
