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
from extras.copilot import tools
from extras.copilot.model import ToolCall, Turn
from extras.voice.transcribe import FakeTranscriber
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
# question gets none. "several" has a passage whose source is dated and one whose source is not. "unusable" is an id the app never offered,
# a reply it cannot use.
ASK_TEXTS = {
    "found": "How many days does a bank have to settle a claim for a deceased depositor?",
    "several": "Which documents and rules apply to a claim at HDFC and ICICI?",
    "none": "Can I claim my father's mutual funds through the bank?",
    "unusable": "Kya bank papa ke dost ko paisa de sakta hai?",
}
ASKS = {"found": ["rbi.319"], "several": ["rbi.319", "hdfc.i-a.title", "icici.policy.10"], "none": [], "unusable": ["no.such.passage"]}


def qa_client(question, offered):
    return {"passage_ids": next((ASKS[k] for k, v in ASK_TEXTS.items() if v == question), [])}


def answers():
    """What the app itself answers to each question it can answer, as the API sends it: what the scenes hold the page to."""
    return {k: qa_answer(ASK_TEXTS[k], qa_client).model_dump(mode="json") for k in ASK_TEXTS if k != "unusable"}


# What the scripted copilot says once the rules have answered (the copilot drops a sentence that has a digit in it).
SENTENCE = "With a dispute, both accounts wait until the dispute is settled before the bank pays."


class Asks:
    """The copilot's model for the scenes: asked anything, it asks the rules what a dispute would change, then says one sentence about the answer."""

    def next_turn(self, system, messages, tool_list, max_tokens):
        if messages[-1].role == "tool":
            return Turn(text=SENTENCE)
        return Turn(tool_calls=(ToolCall("call-1", tools.TOOL_NAME, {"dispute": "yes"}),))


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
            "PAGE_URL": create_app(client=intake_client, qa_client=qa_client, environ=loose),
            "BARE_URL": create_app(environ={}),
            "EXTRAS_URL": create_app(client=intake_client, qa_client=qa_client, environ={**loose, **every_extra(tmp_path, "a")}, transcriber=FakeTranscriber(), copilot_model=Asks()),
            "NO_MODEL_URL": create_app(environ={**loose, **every_extra(tmp_path, "b")}, transcriber=FakeTranscriber()),
            # An allowance of one call to the model, for a minute and for a day: the second call from the scene is turned away with a 429 of each kind.
            # The chat's scenes have apps of their own: every scene comes from one address, so a scene that needs its first call answered cannot share an allowance.
            **{name: create_app(client=intake_client, qa_client=qa_client, environ={**loose, cap: "1"})
               for name, cap in [("MINUTE_CAP_URL", "MODEL_PER_IP_PER_MIN"), ("DAY_CAP_URL", "MODEL_PER_IP_PER_DAY"),
                                 ("CHAT_MINUTE_CAP_URL", "MODEL_PER_IP_PER_MIN"), ("CHAT_DAY_CAP_URL", "MODEL_PER_IP_PER_DAY")]},
            "UPDATE_URL": create_app(client=intake_client, qa_client=qa_client, environ=loose, static_dir=changeable),
        }.items()}
        env = {**os.environ, **urls, "BROWSER": find_browser(), "COPILOT_SENTENCE": SENTENCE, "UPDATE_DIR": str(changeable),
               "READ_TEXTS": json.dumps(READ_TEXTS), "ASK_TEXTS": json.dumps(ASK_TEXTS), "ASK_ANSWERS": json.dumps(answers())}
        done = subprocess.run(
            [NODE, "--test", "--test-force-exit", "--test-timeout=60000", "web_tests/browser/page.mjs"],
            cwd=ROOT, env=env, capture_output=True, timeout=600,
        )
    out = done.stdout.decode("utf-8", "replace") + done.stderr.decode("utf-8", "replace")
    assert done.returncode == 0, out[-4000:]
    assert int(re.search(r"tests (\d+)", out).group(1)) > 0
