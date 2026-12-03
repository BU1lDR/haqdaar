"""The stamps the server writes itself (the counter sheet, the case copilot) are the stamps the page shows.

The page and the server read the same daily-read status (GET /api/checks, which is Checks.status()): static/sources.js turns it into the line
under a source on the page, extras/stamps.py into the line under a printed clause. This feeds both the same status and requires the same stamp
(which line, which day) and the same words. The parity part is skipped, with the reason shown, when node is not installed."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from extras import stamps

ROOT = Path(__file__).resolve().parents[1]
SOURCES_JS = ROOT / "static" / "sources.js"
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node is not installed, so sources.js was not compared")

DRIVER = """
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const [sourcesPath, askPath] = process.argv.slice(1);
const { LINES, stampFor, say } = await import(pathToFileURL(sourcesPath).href);
const { asks, day } = JSON.parse(readFileSync(askPath, 'utf8'));
const keys = Object.keys(LINES).filter((key) => key.startsWith('stamp.'));
process.stdout.write(JSON.stringify({
  none: LINES['checks.none'],
  lines: Object.fromEntries(keys.map((key) => [key, LINES[key]])),
  said: Object.fromEntries(keys.map((key) => [key, { en: say(key, 'en', { date: day }), hi: say(key, 'hi', { date: day }) }])),
  stamps: asks.map(([checks, source, passage]) => stampFor(checks, source, passage)),
}));
"""

LIVE = {
    "sbi-forms": {"date": "2026-12-03", "bad": ["sbi.i-a.1"], "unread": ["sbi.i-b.2"]},
    "hdfc-i-b": {"date": "2026-12-02", "bad": [], "unread": []},
}
HAND = {
    "icici-policy": {"date": "2026-12-01", "how": "copy"},
    "rbi-170md-web-page": {"date": "2026-12-03", "how": "page"},
    "sbi-forms": {"date": "2026-11-30", "how": "copy"},  # a file read again is judged by the reading, whatever the record by hand says
}
STATUS = {"live": LIVE, "hand": HAND, "titles": {}}


def live(**entry):
    return {"live": {"sbi-forms": {"date": "2026-12-03", "bad": [], "unread": [], **entry}}}


def hand(**entry):
    return {"live": {}, "hand": {"icici-policy": {"date": "2026-12-01", "how": "copy", **entry}}}


ASKS = [
    ("found", STATUS, "sbi-forms", "sbi.i-b.1"),
    ("not found", STATUS, "sbi-forms", "sbi.i-a.1"),
    ("the reader could not judge it", STATUS, "sbi-forms", "sbi.i-b.2"),
    ("another file read again", STATUS, "hdfc-i-b", "hdfc.i-b.6"),
    ("a copy checked by hand", STATUS, "icici-policy", "icici.1"),
    ("a page checked by hand", STATUS, "rbi-170md-web-page", "rbi.290"),
    ("no check on record", STATUS, "hdfc-policy", "hdfc.policy.5.i.d"),
    ("a name the table does not have", STATUS, "constructor", "x"),
    ("a name every object has", STATUS, "__proto__", "x"),
    ("no status", None, "sbi-forms", "sbi.i-a.1"),
    ("a number", 5, "sbi-forms", "sbi.i-a.1"),
    ("text", "live", "sbi-forms", "sbi.i-a.1"),
    ("a list", [], "sbi-forms", "sbi.i-a.1"),
    ("an empty table", {}, "sbi-forms", "sbi.i-a.1"),
    ("live is a number", {"live": 5}, "sbi-forms", "sbi.i-a.1"),
    ("live is a list", {"live": []}, "sbi-forms", "sbi.i-a.1"),
    ("the file's entry is a number", {"live": {"sbi-forms": 5}}, "sbi-forms", "sbi.i-a.1"),
    ("the file's entry is a list", {"live": {"sbi-forms": []}}, "sbi-forms", "sbi.i-a.1"),
    ("a day in words", live(date="yesterday", bad=["sbi.i-a.1"]), "sbi-forms", "sbi.i-a.1"),
    ("a day that is not on the calendar", live(date="2026-02-30", bad=["sbi.i-a.1"]), "sbi-forms", "sbi.i-a.1"),
    ("a month that is not one", live(date="2026-13-01", bad=["sbi.i-a.1"]), "sbi-forms", "sbi.i-a.1"),
    ("a day with one digit", live(date="2026-12-3", bad=["sbi.i-a.1"]), "sbi-forms", "sbi.i-a.1"),
    ("a day with a line end", live(date="2026-12-03\n", bad=["sbi.i-a.1"]), "sbi-forms", "sbi.i-a.1"),
    ("a day with a space", live(date="2026-12-03 ", bad=["sbi.i-a.1"]), "sbi-forms", "sbi.i-a.1"),
    ("a day with another script's digits", live(date="\u0968\u0966\u0968\u096c-\u0967\u0968-\u0966\u0969", bad=["sbi.i-a.1"]), "sbi-forms", "sbi.i-a.1"),
    ("markup for a day", live(date="<script>", bad=["sbi.i-a.1"]), "sbi-forms", "sbi.i-a.1"),
    ("a day that is a number", live(date=20261203, bad=["sbi.i-a.1"]), "sbi-forms", "sbi.i-a.1"),
    ("a day missing", {"live": {"sbi-forms": {"bad": ["sbi.i-a.1"], "unread": []}}}, "sbi-forms", "sbi.i-a.1"),
    ("bad is text", live(bad="sbi.i-a.1"), "sbi-forms", "sbi.i-a.1"),
    ("bad holds a number", live(bad=["sbi.i-a.1", 5]), "sbi-forms", "sbi.i-a.1"),
    ("unread is text", live(unread="sbi.i-b.2"), "sbi-forms", "sbi.i-b.2"),
    ("unread is missing", {"live": {"sbi-forms": {"date": "2026-12-03", "bad": []}}}, "sbi-forms", "sbi.i-b.2"),
    ("a reading that cannot be used leaves the record by hand", {**live(date="yesterday"), "hand": HAND}, "sbi-forms", "sbi.i-b.1"),
    ("hand is a number", {"hand": 5}, "icici-policy", "icici.1"),
    ("hand: how is not copy or page", hand(how="scan"), "icici-policy", "icici.1"),
    ("hand: how is missing", {"hand": {"icici-policy": {"date": "2026-12-01"}}}, "icici-policy", "icici.1"),
    ("hand: a day in words", hand(date="today"), "icici-policy", "icici.1"),
    ("hand: no day", {"hand": {"icici-policy": {"how": "copy"}}}, "icici-policy", "icici.1"),
    ("hand: the entry is text", {"hand": {"icici-policy": "copy"}}, "icici-policy", "icici.1"),
]


def py(status, source, passage):
    got = stamps.stamp_for(status, source, passage)
    return None if got is None else {"key": got[0], "date": got[1]}


def from_js(tmp_path, asks):
    """What static/sources.js says about each ask (and the stamp lines and how it says each), as node gives it back."""
    file = tmp_path / "asks.json"
    file.write_text(json.dumps({"asks": [[status, source, passage] for _, status, source, passage in asks], "day": "2026-12-03"}), encoding="utf-8")
    run = subprocess.run([NODE, "--input-type=module", "-e", DRIVER, str(SOURCES_JS), str(file)], capture_output=True, timeout=60)
    assert run.returncode == 0, run.stderr.decode("utf-8", "replace")
    return json.loads(run.stdout.decode("utf-8"))


# ---- the stamp for one passage ------------------------------------------------------------------------------------------------

def test_a_passage_found_again_is_found_one_not_found_is_missing_and_one_the_reader_could_not_judge_says_nothing():
    assert stamps.stamp_for(STATUS, "sbi-forms", "sbi.i-b.1") == ("stamp.found", "2026-12-03")
    assert stamps.stamp_for(STATUS, "sbi-forms", "sbi.i-a.1") == ("stamp.missing", "2026-12-03")
    assert stamps.stamp_for(STATUS, "sbi-forms", "sbi.i-b.2") is None


def test_a_file_checked_by_hand_says_how_and_a_file_with_no_check_says_nothing():
    assert stamps.stamp_for(STATUS, "icici-policy", "icici.1") == ("stamp.hand.copy", "2026-12-01")
    assert stamps.stamp_for(STATUS, "rbi-170md-web-page", "rbi.290") == ("stamp.hand.page", "2026-12-03")
    assert stamps.stamp_for(STATUS, "hdfc-policy", "hdfc.policy.5.i.d") is None


def test_a_file_read_again_is_judged_by_the_reading_and_not_by_the_record_by_hand():
    assert stamps.stamp_for(STATUS, "sbi-forms", "sbi.i-b.1")[0] == "stamp.found"  # HAND also names sbi-forms, as a copy, a day earlier


STAMPED = {"found", "not found", "another file read again", "a copy checked by hand", "a page checked by hand",
           "a reading that cannot be used leaves the record by hand"}


@pytest.mark.parametrize("name, status, source, passage", [a for a in ASKS if a[0] not in STAMPED], ids=lambda v: v if isinstance(v, str) and " " in v else None)
def test_what_the_status_does_not_say_clearly_is_no_stamp(name, status, source, passage):
    assert stamps.stamp_for(status, source, passage) is None


def test_a_reading_that_cannot_be_used_leaves_the_record_by_hand():
    status = {"live": {"sbi-forms": {"date": "yesterday", "bad": [], "unread": []}}, "hand": HAND}
    assert stamps.stamp_for(status, "sbi-forms", "sbi.i-b.1") == ("stamp.hand.copy", "2026-11-30")


def test_the_words_have_the_day_written_in_and_any_language_but_hindi_reads_as_english():
    assert stamps.say("stamp.found", "en", "2026-12-03") == "Checked 2026-12-03: still in the bank's file."
    assert "2026-12-03" in stamps.say("stamp.found", "hi", "2026-12-03") and "{date}" not in stamps.say("stamp.found", "hi", "2026-12-03")
    assert stamps.say("stamp.found", "fr", "2026-12-03") == stamps.say("stamp.found", "en", "2026-12-03")  # any language but hi reads as English


def test_a_line_that_does_not_exist_is_an_error_not_a_blank():
    with pytest.raises(KeyError):
        stamps.say("stamp.nothing", "en", "2026-12-03")


def test_the_line_for_a_source_with_no_check_on_record_is_not_a_stamp_and_reads_as_english_in_any_language_but_hindi():
    assert stamps.none("en") == "No recent check on record."
    assert stamps.none("fr") == stamps.none("en")
    assert re.search("[ऀ-ॿ]", stamps.none("hi")) and stamps.none("hi") != stamps.none("en")
    assert "{date}" not in stamps.none("en") and "{date}" not in stamps.none("hi")
    assert "checks.none" not in stamps.LINES and not any(key == "none" for key in stamps.LINES)  # a stamp is a line about a day; this is not


# ---- the page and the server agree ------------------------------------------------------------------------------------------------

@needs_node
def test_the_server_says_the_stamps_in_the_words_the_page_does(tmp_path):
    page = from_js(tmp_path, ASKS[:1])
    assert page["lines"] == stamps.LINES
    assert set(page["lines"]) == {"stamp.found", "stamp.missing", "stamp.hand.copy", "stamp.hand.page"}
    assert page["none"] == stamps.NONE  # the one reviewed text of "No recent check on record." is the page's
    for key in stamps.LINES:
        assert page["said"][key] == {"en": stamps.say(key, "en", "2026-12-03"), "hi": stamps.say(key, "hi", "2026-12-03")}


@needs_node
def test_the_server_finds_the_stamp_the_page_finds_for_every_ask(tmp_path):
    page = from_js(tmp_path, ASKS)["stamps"]
    assert len(page) == len(ASKS)
    different = [(name, py(status, source, passage), said) for (name, status, source, passage), said in zip(ASKS, page)
                 if py(status, source, passage) != said]
    assert different == []
    assert {s["key"] for s in page if s} == {"stamp.found", "stamp.missing", "stamp.hand.copy", "stamp.hand.page"}  # the table reaches every line
    assert sum(s is None for s in page) > 25  # and most of the odd asks are no stamp
