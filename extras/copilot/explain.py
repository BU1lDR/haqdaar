"""The copilot's prose: what the model writes once the rule engine has answered. `guard` returns it as it may be shown, or
None when it may not be, and then the user gets the diff alone. The numbers rule is the point: a figure that neither the
person nor the rule engine gave the model is the one thing the prose must not add. It checks figures written as digits and
nothing else: a number in words, or a sign such as one half, passes (the page calls the prose automated and unreviewed)."""
import re

from pydantic import TypeAdapter

from contract.models import Plain
from extras.copilot.screen import clean, digits

MAX = 800  # Plain's own limit: the rule is the contract's, this only fails sooner
_PLAIN = TypeAdapter(Plain)
# A figure is written with western grouping (1,500,000), Indian grouping (15,00,000) or none, then an optional decimal part.
# A comma that does not group digits ("1,5", "5,10,15") ends the figure, so a list is never read as one number.
_FIGURE = re.compile(r"(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,2}(?:,[0-9]{2})*,[0-9]{3}|[0-9]+)(?:\.[0-9]+)?")


def _figures(text):
    """The figures in `text` that are written as digits (of any script), without their commas."""
    return {f.replace(",", "") for f in _FIGURE.findall(digits(text))}


def guard(text, given):
    """`text` as one line of plain text if it is one and each of its figures is in some string of `given`; otherwise None."""
    if not isinstance(text, str):
        return None
    try:
        text = _PLAIN.validate_python(clean(text, MAX))
    except ValueError:  # `clean` refused it, or the contract's own rule did (a pydantic error is a ValueError)
        return None
    known = set().union(*map(_figures, given))
    return text if _figures(text) <= known else None
