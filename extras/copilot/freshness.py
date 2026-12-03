"""The copilot's second tool, source_freshness: "are these rules, forms and documents current?" answered from the daily read, not from the model.

The model is only told that the app lists the days, and what it must not say. The list is made here from the status of the daily read
(Checks.status(): app/readcheck.py) and the passages the answer rests on, in the app's own words (extras/stamps.py), so a day or a
"current" never comes from the model. routes.py drops the model's own words whenever this tool ran. Nothing here calls anyone."""
import json

from extras import stamps

TOOL_NAME = "source_freshness"
LANGS = ("en", "hi")
DESCRIPTION = (
    "Lists the day each source behind this case was last checked, in the app's own words. Call it, with an empty object, when the "
    "question asks whether the rules, forms or documents are current, up to date, changed or checked. It does not say whether "
    "anything is current."
)
CONTENT = json.dumps({
    "listed": "The app shows the day each source was last checked, in its own words.",
    "rule": "Do not say whether any rule, form or document is current, up to date, changed or unchanged, and do not name a day.",
}, separators=(",", ":"))


def tool_spec():
    """The tool as the model is offered it: a name, what it does, and an input of nothing. A fresh dict each time."""
    return {"name": TOOL_NAME, "description": DESCRIPTION,
            "input_schema": {"type": "object", "properties": {}, "additionalProperties": False}}


def _walk(node, found):
    """Every citation under `node` (a mapping with a text `passage_id` and a text `source`), into `found`: {source: (title, [passages])}."""
    if isinstance(node, dict):
        passage, source = node.get("passage_id"), node.get("source")
        if isinstance(passage, str) and isinstance(source, str):
            title = node.get("source_title")
            entry = found.setdefault(source, (title if isinstance(title, str) and title.strip() else source, []))
            if passage not in entry[1]:
                entry[1].append(passage)
        for value in node.values():
            _walk(value, found)
    elif isinstance(node, list):
        for value in node:
            _walk(value, found)


def cited(base, records):
    """The sources an answer rests on: those the case's result cites, then those the scenarios cite, each once with the passages cited,
    in the order first cited. {source: (title, [passage ids])}."""
    found = {}
    _walk(base.model_dump(mode="json"), found)
    _walk(records, found)
    return found


def line_for(status, source, passages):
    """(line key, day) that holds for the whole source, or None. A source is as well checked as its least checked passage: one passage
    not found makes the source not found, and one the daily read could not judge, or has no check on record, leaves nothing to say."""
    got = [stamps.stamp_for(status, source, passage) for passage in passages]
    if not got:
        return None
    for stamp in got:
        if stamp and stamp[0] == "stamp.missing":
            return stamp
    return got[0] if got[0] and all(stamp == got[0] for stamp in got) else None


def report(status, base, records):
    """What the page lists: one {"title", "text": {"en", "hi"}} for each source `cited` finds."""
    out = []
    for source, (title, passages) in cited(base, records).items():
        line = line_for(status, source, passages)
        text = {lang: stamps.none(lang) if line is None else stamps.say(line[0], lang, line[1]) for lang in LANGS}
        out.append({"title": title, "text": text})
    return out
