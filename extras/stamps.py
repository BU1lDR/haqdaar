"""What the daily read of the sources says about one passage, in the words the page uses (the Python twin of stampFor and say in static/sources.js).

The page shows these lines from GET /api/checks. The pages and answers the server writes itself (the counter sheet, the case copilot) need them
too and cannot run the page's script, so this says the same in Python; extras/test_stamps.py feeds both the same status and requires the same
stamp and the same words. The status is Checks.status(): {"live": {source: {"date", "bad", "unread"}}, "hand": {source: {"date", "how"}}, "titles": ...}.
It is read as data: anything that is not what it should be is no stamp, never an error. Extras import nothing from the core, so this takes the status
it is given and asks no one."""
import re
from datetime import date

# The project owner reviewed the Hindi of these four lines on 3 Dec 2026 (not an independent review). They are the page's own, word for word.
LINES = {
    "stamp.found": {
        "en": "Checked {date}: still in the bank's file.",
        "hi": "{date} को जाँचा गया: ये शब्द अब भी बैंक की फ़ाइल में हैं।",
    },
    "stamp.missing": {
        "en": "Checked {date}: not found in the bank's file. It may have changed. Ask the branch what applies now.",
        "hi": "{date} को जाँचा गया: ये शब्द बैंक की फ़ाइल में नहीं मिले। फ़ाइल बदल गई हो सकती है। शाखा से पूछें कि अब क्या लागू है।",
    },
    "stamp.hand.copy": {
        "en": "Checked by hand {date}: same words as the bank's file.",
        "hi": "{date} को हाथ से जाँचा गया: शब्द बैंक की फ़ाइल जैसे ही हैं।",
    },
    "stamp.hand.page": {
        "en": "Checked by hand {date}: the page shows the same date and version.",
        "hi": "{date} को हाथ से जाँचा गया: पेज पर वही तारीख़ और वर्ज़न है।",
    },
}
HOW = ("copy", "page")  # how a file is checked by hand: its copy was compared, or its page shows the same date and version
# The page's "checks.none" line (reviewed by the project owner on 3 Dec 2026, not independent). It says no day, so it is not one of the stamps above.
NONE = {"en": "No recent check on record.", "hi": "हाल की कोई जाँच दर्ज नहीं है।"}


def _day(value):
    """The text when it is a real calendar day written YYYY-MM-DD with ASCII digits, else None."""
    if not (isinstance(value, str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value)):
        return None
    try:
        date.fromisoformat(value)
    except ValueError:
        return None
    return value


def _own(table, key):
    return table.get(key) if isinstance(table, dict) else None


def _texts(value):
    return isinstance(value, list) and all(isinstance(s, str) for s in value)


def stamp_for(status, source, passage):
    """(line key, day) for one passage of one source, or None. A file read again says whether this passage was found (one the reader could not
    judge says nothing); a file with no usable reading says how it was checked by hand; a file with neither says nothing."""
    read = _own(_own(status, "live"), source)
    if isinstance(read, dict) and _day(read.get("date")) and _texts(read.get("bad")) and _texts(read.get("unread")):
        if passage in read["unread"]:
            return None
        return ("stamp.missing" if passage in read["bad"] else "stamp.found", read["date"])
    hand = _own(_own(status, "hand"), source)
    if isinstance(hand, dict) and _day(hand.get("date")) and hand.get("how") in HOW:
        return (f"stamp.hand.{hand['how']}", hand["date"])
    return None


def say(key, lang, day):
    """The line in the language asked for (any language but "hi" reads as English) with the day written in."""
    return LINES[key]["hi" if lang == "hi" else "en"].replace("{date}", day)


def none(lang):
    """What a source with no usable check on record says (any language but "hi" reads as English)."""
    return NONE["hi" if lang == "hi" else "en"]
