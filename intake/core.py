"""Intake: the user's own words in, a Draft the user can check out.

The model reads and the code decides what to keep: a fact survives only when its quote is found, whole-word, in the
user's text. The text is screened before any model sees it. Nothing here calls a real model; the caller passes a client.
"""
import re
import unicodedata
from collections.abc import Callable
from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal

from pydantic import ValidationError

from contract.models import Balance
from intake.models import QUOTE_MAX, Amount, Draft, DraftAccount, Extraction, Notice

MAX_TEXT = 2000
ATTEMPTS = 2  # one try and one retry for a reply that breaks the agreed shape
ACCOUNT_FACTS = ("bank", "kind", "holders", "survivorship", "other_holder_alive", "nominee")
CASE_FACTS = ("claimant_role", "will", "will_probated", "dispute", "restraining_order")
UNIT = {"rupees": 1, "thousand": 1_000, "lakh": 100_000, "crore": 10_000_000}
ABOUT = Decimal("0.1")  # ponytail: "about" widens a sum by a flat 10% each way, a guess; the card shows the range to correct
_NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")  # a figure as written: digits of any script, commas, an optional decimal part

Client = Callable[[str], "str | dict"]  # gets the normalised text, returns the model's JSON (as text or as a dict)


class Rejected(Exception):
    """The text must not go to the model. `reason` says why and never repeats any of the text."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


class Unusable(Exception):
    """The model gave no reply in the agreed shape, even after a retry."""


# --- the text ----------------------------------------------------------------------------------------------------------

def normalise(text: str) -> str:
    """NFC, no control or invisible characters (ZWNJ and ZWJ stay: Indic words need them), single spaces."""
    keep = (c for c in text if c.isspace() or c in "\u200c\u200d" or not unicodedata.category(c).startswith("C"))
    return unicodedata.normalize("NFC", " ".join("".join(keep).split()))


def _word(ch: str) -> bool:
    # Letters, marks and numbers. Not \w: it misses Devanagari vowel signs (category Mc).
    return unicodedata.category(ch)[0] in "LMN"


def _trim(s: str) -> str:
    i, j = 0, len(s)
    while i < j and not _word(s[i]):
        i += 1
    while j > i and not _word(s[j - 1]):
        j -= 1
    return s[i:j]


def find(text: str, quote: str, limit: int = QUOTE_MAX) -> str | None:
    """The text's own wording of `quote`, or None. Case and whitespace may differ; the match must be whole-word and short
    enough to show (NFC can lengthen a quote, and a Draft holds nothing longer than QUOTE_MAX; `limit` is for a caller whose
    quotes may be longer)."""
    text = normalise(text)
    words = _trim(normalise(quote)).split()
    if not words:
        return None
    rx = re.compile(" ".join(re.escape(w) for w in words), re.IGNORECASE)  # both sides are normalised: one space between words
    pos = 0
    while m := rx.search(text, pos):
        a, b = m.span()
        if (a == 0 or not _word(text[a - 1])) and (b == len(text) or not _word(text[b])):
            found = m.group()
            return found if len(found) <= limit else None
        pos = a + 1  # not finditer: a rejected match must not hide a later one that overlaps it
    return None


_LONG_NUMBER = re.compile(r"(?:\d[ -]?){9,}")  # account, phone and Aadhaar numbers; amounts have commas and fewer digits
_PAN = re.compile(r"[A-Za-z]{5}\d{4}[A-Za-z]")  # no word boundary: a PAN glued to other letters is still a PAN
_EMAIL = re.compile(r"[^\s@]+@[^\s@]+")  # an email address or a UPI handle (name@bank): a word glued to an @


def screen(text: str) -> None:
    """Raise Rejected for text that must not leave the server. The reason never echoes the match."""
    text = normalise(text)  # an invisible character must not split a number into pieces the patterns miss
    if not text:
        raise Rejected("empty")
    if len(text) > MAX_TEXT:  # before the patterns, not with them: _EMAIL is quadratic on a long run without spaces
        raise Rejected("too_long")
    for reason, rx in (("long_number", _LONG_NUMBER), ("pan", _PAN), ("email", _EMAIL)):
        if rx.search(text):
            raise Rejected(reason)


HIDDEN = "[hidden]"


def redact(text: str) -> tuple[str, int]:
    """`text` with every long number, PAN and email or UPI handle replaced by HIDDEN, and how many were replaced. For a
    caller whose text is a letter from a bank, which always carries an account number: screen() would refuse it. The
    separator after a number stays, so the words around it stay apart. Normalise and cap the length first, as screen() does."""
    count = 0

    def number(m):
        nonlocal count
        count += 1
        return HIDDEN + m.group()[len(m.group().rstrip(" -")):]  # keep the space or hyphen the number's last digit swallowed

    text = _LONG_NUMBER.sub(number, text)
    for rx in (_PAN, _EMAIL):
        text, n = rx.subn(HIDDEN, text)
        count += n
    return text, count


# --- the model's reply -------------------------------------------------------------------------------------------------

def extract(text: str, client: Client) -> Draft:
    """Screen the text, ask the client, check the reply's shape (one retry), keep only facts whose quotes are in the text.

    A client exception is not caught here: a timeout is the caller's to show, not ours to retry or hide.
    """
    text = normalise(text)
    screen(text)
    for _ in range(ATTEMPTS):
        reply = client(text)
        try:
            ex = Extraction.model_validate_json(reply) if isinstance(reply, str) else Extraction.model_validate(reply)
        except ValidationError:
            continue
        return _draft(text, ex)
    raise Unusable


def _balance(a: Amount, wording: str) -> Balance | None:
    """The balance `a` says, or None when its numbers do not fit its wording or the contract."""
    n = Decimal(str(a.number))  # via str: Decimal(1.1) is not 1.1
    m = None if a.number_to is None else Decimal(str(a.number_to))
    if (m is not None) != (a.qualifier == "between"):
        return None
    written = {Decimal(x.replace(",", "")) for x in _NUMBER.findall(wording)}
    # ponytail: a wording with no digit ("dedh lakh") is taken at the model's word; the card shows both side by side
    if written and not {x for x in (n, m) if x is not None} <= written:
        return None
    q = a.qualifier
    if q == "exact":
        lo, hi = n, n
    elif q == "about":
        lo, hi = n * (1 - ABOUT), n * (1 + ABOUT)
    elif q == "at_least":
        lo, hi = n, None
    elif q == "at_most":
        lo, hi = Decimal(0), n
    else:
        lo, hi = sorted((n, m))
    k = UNIT[a.unit]
    try:
        return Balance(low=int((lo * k).to_integral_value(ROUND_FLOOR)),
                       high=None if hi is None else int((hi * k).to_integral_value(ROUND_CEILING)))
    except ValidationError:  # more than the contract allows
        return None


def _draft(text: str, ex: Extraction) -> Draft:
    d = Draft()

    def take(fact, pointer):
        """The fact's value if its quote is in the text, else None; the text's own wording goes in as evidence."""
        if fact is None:
            return None
        found = find(text, fact.quote)
        if found is None:
            d.notices.append(Notice(kind="quote_not_found", pointer=pointer))
            return None
        d.evidence[pointer] = found
        return fact.value

    def balance(a, pointer):
        """The balance the amount says; an unknown one, with a notice that says why, when it cannot be read."""
        if a is None:
            return Balance()
        found = find(text, a.quote)
        if found is None:
            d.notices.append(Notice(kind="quote_not_found", pointer=pointer))
            return Balance()
        b = _balance(a, found)
        if b is None:
            d.notices.append(Notice(kind="balance_unreadable", pointer=pointer, quote=found))
            return Balance()
        d.evidence[pointer] = found
        if a.qualifier == "about":
            d.notices.append(Notice(kind="balance_approximate", pointer=pointer, quote=found))
        return b

    for a in ex.accounts:
        i = len(d.accounts)  # the account's place in the draft, which is not always its place in the reply
        gone = a.bank and a.bank.value == "other" and find(text, a.bank.quote)
        if gone:  # a bank the app does not cover: say so and leave the account out
            d.notices.append(Notice(kind="bank_not_covered", quote=gone))
            continue
        got = {k: take(getattr(a, k), f"/accounts/{i}/{k}") for k in ACCOUNT_FACTS}
        bal = balance(a.balance, f"/accounts/{i}/balance")
        d.accounts.append(DraftAccount(**{k: v for k, v in got.items() if v is not None}, balance=bal))
    for k in CASE_FACTS:
        v = take(getattr(ex, k), "/" + k)
        if v is not None:
            setattr(d, k, v)
    for f in ex.out_of_scope:
        found = find(text, f.quote)
        if found is None:
            d.notices.append(Notice(kind="quote_not_found", pointer="/out_of_scope"))
        elif f.value not in d.out_of_scope:  # each kind once
            d.evidence[f"/out_of_scope/{len(d.out_of_scope)}"] = found
            d.out_of_scope.append(f.value)
    return d
