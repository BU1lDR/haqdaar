"""The page, driven in a real headless browser (Edge or Chrome) against the real app with fake model clients.

The scenes are in web_tests/browser/page.mjs (the driver is cdp.mjs). Skipped when node or a browser is not installed;
set BROWSER to a browser's path to choose one.
"""
import contextlib
import json
import os
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

import pytest
import uvicorn

from app.main import create_app
from decode import read as read_letter
from extras.copilot import tools
from extras.copilot.model import ToolCall, Turn
from extras.voice.transcribe import FakeTranscriber
from intake.core import normalise, redact
from qa.core import answer as qa_answer

ROOT = Path(__file__).resolve().parent.parent
NODE = shutil.which("node")
INSTALLED = (
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
)


def find_browser():
    named = os.environ.get("BROWSER")
    if named:
        return named
    for name in ("msedge", "chrome", "google-chrome", "chromium"):
        found = shutil.which(name)
        if found:
            return found
    return next((p for p in INSTALLED if Path(p).exists()), None)


@contextlib.contextmanager
def served(app):
    """Run the app on a free local port in a thread, and give its address."""
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=0, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    end = time.monotonic() + 10
    while not server.started:
        if not thread.is_alive() or time.monotonic() > end:
            raise RuntimeError("the server did not start")
        time.sleep(0.02)
    try:
        yield "http://127.0.0.1:%d" % server.servers[0].sockets[0].getsockname()[1]
    finally:
        server.should_exit = True
        thread.join(10)


def fact(value, quote):
    return {"value": value, "quote": quote}


def reading(*accounts, **kw):
    """What a model's reply holds: the accounts it found and, in kw, the facts about the case; all else is unsaid."""
    keys = ("bank", "kind", "holders", "survivorship", "other_holder_alive", "nominee", "balance")
    return {"accounts": [{k: a.get(k) for k in keys} for a in accounts], "claimant_role": None, "will": None,
            "will_probated": None, "dispute": None, "restraining_order": None, "out_of_scope": [], **kw}


# The texts the scenes type into the box (they get them from READ_TEXTS), and what the fake model says about each. Any other text is
# answered with nothing usable, which the server turns into a failed read.
READ_TEXTS = {
    "found": "papa guzar gaye. SBI mein savings account hai, nominee nahi hai. Main unka beta hoon.",
    "unmatched": "papa guzar gaye. SBI mein account hai.",
    "other_bank": "papa guzar gaye. PNB mein FD hai.",
    "unusable": "papa guzar gaye. Kuch samajh nahi aa raha.",
}
READS = {
    "found": reading({"bank": fact("sbi", "SBI"), "kind": fact("savings", "savings account"), "nominee": fact("no", "nominee nahi hai")},
                     claimant_role=fact("legal_heir", "Main unka beta hoon")),
    "unmatched": reading({"bank": fact("hdfc", "HDFC")}),  # a bank the text never names
    "other_bank": reading({"bank": fact("other", "PNB"), "kind": fact("term_deposit", "FD")}),
}


def intake_client(text):
    return next((READS[k] for k, v in READ_TEXTS.items() if v == text and k in READS), {})


# The questions the scenes type into the question box (they get them from ASK_TEXTS) and the passages the fake model picks for each; any other
# question gets none. "several" has a passage whose source is dated and one whose source is not. "changed" has two passages of one file that the daily check of the sources
# (FakeChecks) read again: one it did not find, one it could not judge. "unusable" is an id the app never offered,
# a reply it cannot use. "declined" is a question the documents do not answer and that the scripted copilot will not run the rules for (Asks, below).
ASK_TEXTS = {
    "found": "How many days does a bank have to settle a claim for a deceased depositor?",
    "several": "Which documents and rules apply to a claim at HDFC and ICICI?",
    "none": "Can I claim my father's mutual funds through the bank?",
    "declined": "Is the branch open on Sundays for claims?",
    "changed": "What does HDFC take as proof of identity and address?",
    "unusable": "Kya bank papa ke dost ko paisa de sakta hai?",
}
ASKS = {"found": ["rbi.319"], "several": ["rbi.319", "hdfc.i-a.title", "icici.policy.10"], "changed": ["hdfc.i-b.6", "hdfc.i-b.title"], "none": [], "declined": [], "unusable": ["no.such.passage"]}


def qa_client(question, offered):
    return {"passage_ids": next((ASKS[k] for k, v in ASK_TEXTS.items() if v == question), [])}


def answers():
    """What the app itself answers to each question it can answer, as the API sends it: what the scenes hold the page to."""
    return {k: qa_answer(ASK_TEXTS[k], qa_client).model_dump(mode="json") for k in ASK_TEXTS if k != "unusable"}


# The letters the scenes type into the letter box (they get them from LETTER_TEXTS) and what the fake model picks out of each. "found" asks for three
# things: one with a document and a passage, one with a document and two passages, one the documents do not mention. "hidden" holds a long number,
# which the server hides before the model sees the letter. "word" is a request that is one long word, for a narrow screen. "hindi" is a letter in Hindi with one request. Any other letter
# ("unusable") gets a reply the app cannot use, which it turns into a failed reading.
LETTER_TEXTS = {
    "found": "Dear Sir, we cannot settle the claim yet. Please send a bond of indemnity, a copy of your identity proof and a no objection letter from the ward office.",
    "nothing": "Dear Sir, we have received your claim form and thank you for it.",
    "hidden": "Dear Sir, for account " + "7" * 12 + " please send a bond of indemnity.",
    "word": "Q" * 150,
    "hindi": "\u092e\u0939\u094b\u0926\u092f, \u0926\u093e\u0935\u093e \u0928\u093f\u092a\u091f\u093e\u0928\u0947 \u0915\u0947 \u0932\u093f\u090f \u0915\u0943\u092a\u092f\u093e \u0915\u094d\u0937\u0924\u093f\u092a\u0942\u0930\u094d\u0924\u093f \u092c\u093e\u0902\u0921 \u092d\u0947\u091c\u0947\u0902\u0964",
    "unusable": "Dear Sir, we regret the delay.",
}


def asks(*found):
    return {"requests": [{"quote": q, "doc": d, "passage_ids": ids} for q, d, ids in found]}


LETTER_READS = {
    "found": asks(("a bond of indemnity", "indemnity_bond", ["sbi.i-c.title"]),
                  ("a copy of your identity proof", "ovd", ["sbi.i-b.fn3", "sbi.i-b.6"]),
                  ("a no objection letter from the ward office", None, [])),
    "nothing": asks(),
    "hidden": asks(("a bond of indemnity", "indemnity_bond", ["sbi.i-c.title"])),
    "word": asks(("Q" * 150, None, [])),
    "hindi": asks(("\u0915\u094d\u0937\u0924\u093f\u092a\u0942\u0930\u094d\u0924\u093f \u092c\u093e\u0902\u0921", "indemnity_bond", ["sbi.i-c.title"])),
}
LETTER_SEEN = {k: redact(normalise(v))[0] for k, v in LETTER_TEXTS.items()}  # the letter as the model gets it: long numbers already hidden


def decode_client(letter, bank, offered):
    return next((LETTER_READS[k] for k, v in LETTER_SEEN.items() if v == letter and k in LETTER_READS), {})


def letter_answers():
    """What the app itself answers to each letter it can read (SBI), as the API sends it: what the scenes hold the page to."""
    return {k: read_letter(LETTER_TEXTS[k], "sbi", decode_client).model_dump(mode="json") for k in LETTER_READS}


# What the scripted copilot says once the rules have answered (the copilot drops a sentence that has a digit in it).
SENTENCE = "With a dispute, both accounts wait until the dispute is settled before the bank pays."


class Asks:
    """The copilot's model for the scenes: asked anything, it asks the rules what a dispute would change, then says one sentence about the answer; asked the one question
    in ASK_TEXTS as "declined", it answers in words and asks the rules nothing, so the route has nothing to show."""

    def next_turn(self, system, messages, tool_list, max_tokens):
        if json.loads(messages[0].text)["question"] == ASK_TEXTS["declined"]:
            return Turn(text="Nothing in the rules is changed by this.")
        if messages[-1].role == "tool":
            return Turn(text=SENTENCE)
        return Turn(tool_calls=(ToolCall("call-1", tools.TOOL_NAME, {"dispute": "yes"}),))


class FakeWatch:
    """The page watch for the scenes (app/watch.py is the real one and asks Olostep; this one asks nobody): SBI's pages were read and have not changed
    since 1 Dec, HDFC's changed on 5 Dec, and no other bank has a reading."""

    def status(self):
        return {"sbi": {"state": "ok", "date": "2026-12-02", "since": "2026-12-01"}, "hdfc": {"state": "changed", "date": "2026-12-05"}}


SOURCE_TITLES = {sid: src["title"] for sid, src in json.loads((ROOT / "corpus" / "passages.json").read_text(encoding="utf-8"))["sources"].items()}  # every source, as the real checks name them


class FakeChecks:
    """The daily read of the sources for the scenes (app/readcheck.py is the real one and asks Olostep; this one asks nobody): SBI's file was read again on 3 Dec and every passage was found;
    HDFC's file with the forms of one kind (hdfc-i-b) was read again on 2 Dec, and one of its passages was not found and one could not be judged; the RBI page was checked by hand on 3 Dec;
    no other file has a check (the example's plans are SBI's and HDFC's, in that order). It names every source by its title in the corpus, as the real one does."""

    def status(self):
        return {"live": {"sbi-forms": {"date": "2026-12-03", "bad": [], "unread": []},
                         "hdfc-i-b": {"date": "2026-12-02", "bad": ["hdfc.i-b.6"], "unread": ["hdfc.i-b.title"]}},
                "hand": {"rbi-170md-web-page": {"date": "2026-12-03", "how": "page"}},
                "titles": SOURCE_TITLES}


def every_extra(tmp_path, name):
    """Settings with every extra switched on and no limit that a scene could meet, and a voice ledger of its own."""
    on = {key: "1" for key in ("FEATURE_VOICE", "FEATURE_COUNTER_SHEET", "FEATURE_WHATIF", "FEATURE_GATHER", "FEATURE_COPILOT")}
    loose = {key: "1000" for key in ("VOICE_PER_IP_PER_MIN", "VOICE_GLOBAL_PER_MIN", "VOICE_STATUS_PER_MIN", "COPILOT_PER_IP_PER_MIN", "COPILOT_GLOBAL_PER_MIN", "SHEET_PER_IP_PER_MIN")}
    return {**on, **loose, "VOICE_LEDGER_PATH": str(tmp_path / f"{name}.json")}


@pytest.mark.skipif(NODE is None or find_browser() is None, reason="node or a browser is not installed")
def test_the_page_in_a_real_browser(tmp_path):
    # The scenes press Read and ask far more often than the real allowances of calls a minute and a day per address, and all of them come from one address.
    loose = {"MODEL_PER_IP_PER_MIN": "1000", "MODEL_PER_IP_PER_DAY": "100000", "MODEL_PER_DAY": "999999"}
    # A copy of the page's files that one scene changes on disk (UPDATE_DIR), to see a browser that keeps the old copy of the page take the new one.
    changeable = tmp_path / "static"
    shutil.copytree(ROOT / "static", changeable)
    with contextlib.ExitStack() as stack:
        urls = {name: stack.enter_context(served(app)) for name, app in {
            "PAGE_URL": create_app(client=intake_client, qa_client=qa_client, decode_client=decode_client, environ=loose),
            "BARE_URL": create_app(environ={}),
            "FRESH_URL": create_app(client=intake_client, qa_client=qa_client, decode_client=decode_client, environ=loose, watch=FakeWatch()),
            "CHECKED_URL": create_app(client=intake_client, qa_client=qa_client, decode_client=decode_client, environ=loose, checks=FakeChecks()),
            "EXTRAS_URL": create_app(client=intake_client, qa_client=qa_client, decode_client=decode_client, environ={**loose, **every_extra(tmp_path, "a")}, transcriber=FakeTranscriber(), copilot_model=Asks()),
            "NO_MODEL_URL": create_app(environ={**loose, **every_extra(tmp_path, "b")}, transcriber=FakeTranscriber()),
            # An allowance of one call to the model, for a minute and for a day: the second call from the scene is turned away with a 429 of each kind.
            # The letter's scenes have apps of their own: every scene comes from one address, so a scene that needs its first call answered cannot share an allowance.
            **{name: create_app(client=intake_client, qa_client=qa_client, decode_client=decode_client, environ={**loose, cap: "1"})
               for name, cap in [("MINUTE_CAP_URL", "MODEL_PER_IP_PER_MIN"), ("DAY_CAP_URL", "MODEL_PER_IP_PER_DAY"),
                                 ("LETTER_MINUTE_CAP_URL", "MODEL_PER_IP_PER_MIN"), ("LETTER_DAY_CAP_URL", "MODEL_PER_IP_PER_DAY")]},
            "UPDATE_URL": create_app(client=intake_client, qa_client=qa_client, environ=loose, static_dir=changeable),
        }.items()}
        env = {**os.environ, **urls, "BROWSER": find_browser(), "COPILOT_SENTENCE": SENTENCE, "UPDATE_DIR": str(changeable),
               "READ_TEXTS": json.dumps(READ_TEXTS), "ASK_TEXTS": json.dumps(ASK_TEXTS), "ASK_ANSWERS": json.dumps(answers()),
               "LETTER_TEXTS": json.dumps(LETTER_TEXTS), "LETTER_ANSWERS": json.dumps(letter_answers())}
        only = [f"--test-name-pattern={os.environ['NAVIGATOR_ONLY']}"] if os.environ.get("NAVIGATOR_ONLY") else []  # a way to run some of the scenes alone: part of their names
        done = subprocess.run(
            [NODE, "--test", "--test-force-exit", "--test-timeout=60000", *only, "web_tests/browser/page.mjs"],
            cwd=ROOT, env=env, capture_output=True, timeout=600,
        )
    out = done.stdout.decode("utf-8", "replace") + done.stderr.decode("utf-8", "replace")
    if os.environ.get("NAVIGATOR_LOG"):  # the whole of what the scenes said, for a person looking for what failed
        with open(os.environ["NAVIGATOR_LOG"], "w", encoding="utf-8") as log:
            log.write(out)
    assert done.returncode == 0, out[-4000:]
    assert int(re.search(r"tests (\d+)", out).group(1)) > 0
