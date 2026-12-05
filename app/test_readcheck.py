"""The daily read (app/readcheck.py): Olostep reads each SBI and HDFC file again and the page says which saved passages it found in
them. ASCII only. No test reaches any address but this machine (a guard fails one that tries); no real key, file or credit is used."""
import http.server
import importlib.util
import json
import logging
import socket
import threading
import time
from pathlib import Path

import pytest

from app import readcheck
from app.readcheck import Checks, read_passages
from app.watch import WatchError

ROOT = Path(__file__).resolve().parent.parent
KEY = "OLO-SECRET-KEY-123"

NOW = 1796295553         # 2026-12-03 10:59:13 UTC, 16:29 in India
LATE_NIGHT = 1796241600  # 2026-12-02 20:00:00 UTC: already 3 Dec at 01:30 in India
DAY = 86400


@pytest.fixture(autouse=True)
def only_this_machine(monkeypatch):
    real = socket.socket.connect

    def connect(self, address):
        if not (isinstance(address, tuple) and address[0] == "127.0.0.1"):
            raise AssertionError("network access attempted")
        return real(self, address)

    monkeypatch.setattr(socket.socket, "connect", connect)


# --- what the files and the corpus look like in these tests --------------------------------------------------------------

T1 = "Claims up to Rs 15,00,000 need no surety."
T2 = "The bank settles the claim within 15 calendar days."
T3 = "Bring the death certificate and a KYC document."
FILE = ("## Claims\n\n1.  Claims up to **Rs 15,00,000** need no surety.\n2.  The bank settles the claim within 15 calendar days.\n"
        "3.  Bring the death certificate and a KYC document.\n")
NO_T2 = FILE.replace("2.  The bank settles the claim within 15 calendar days.\n", "")
SBI, HDFC = "https://sbi.bank.in/a/forms.pdf", "https://www.hdfc.bank.in/a/b.pdf"
ICICI, RBI = "https://www.icici.bank.in/a/c.pdf", "https://www.rbi.org.in/Scripts/d.aspx?Id=1"
TITLES = {"sbi-forms": "SBI forms", "hdfc-i-a": "HDFC Annex I-A", "icici-annex-1": "ICICI Annex 1", "rbi-page": "RBI page"}  # what the page lists the sources by


def passages(*texts):
    return [{"id": f"t.{i}", "source": "s", "locator": "p", "path": "x", "text": t} for i, t in enumerate(texts, 1)]


def corpus():
    def ps(sid, *texts):
        return [{"id": f"{sid}.{i}", "source": sid, "locator": "p", "path": "x", "text": t} for i, t in enumerate(texts, 1)]

    urls = {"sbi-forms": SBI, "hdfc-i-a": HDFC, "icici-annex-1": ICICI, "rbi-page": RBI}
    return {"sources": {sid: {"url": url, "title": TITLES[sid]} for sid, url in urls.items()},
            "passages": ps("sbi-forms", T1, T2) + ps("hdfc-i-a", T3) + ps("icici-annex-1", T1) + ps("rbi-page", T2)}


def got(text=FILE, credits=1):
    return {"markdown": text, "credits": credits}


class Scrape:
    """Stands in for the transport: per address one reply, or a list of them (the next each call, the last repeating); an Exception
    is raised. Every address asked for is recorded, whether or not the test expected it."""

    def __init__(self, replies):
        self.replies = {url: list(r) if isinstance(r, list) else [r] for url, r in replies.items()}
        self.urls = []

    def __call__(self, url):
        self.urls.append(url)
        queue = self.replies[url]
        reply = queue.pop(0) if len(queue) > 1 else queue[0]
        if isinstance(reply, Exception):
            raise reply
        return reply


class Clock:
    def __init__(self, now):
        self.now = now

    def __call__(self):
        return self.now


def make(replies, *, left=5000, hand=None, now=NOW, **kw):
    clock = Clock(now)
    scrape = Scrape(replies)
    credits = left if callable(left) else (lambda: left)
    return Checks(corpus(), hand or {}, scrape, credits, clock=clock, **kw), scrape, clock


GOOD = {SBI: got(), HDFC: got()}


# --- the reader is the drift tool's reader -------------------------------------------------------------------------------

def drift():
    spec = importlib.util.spec_from_file_location("drift", ROOT / "corpus" / "tools" / "drift.py")
    tool = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(tool)
    return tool


CASES = [
    (FILE, T1 + " " + T2, "ok"),
    (FILE.replace("15,00,000", "20,00,000"), T1, "numbers differ"),
    (FILE.replace("surety", "security"), T1, "not found"),
    (FILE.replace("15 calendar", "30 calendar"), T2, "numbers differ"),
    ("Bring the death certificate and a KYC document.", "Bring (1) the death certificate and (2) a KYC document.", "ok"),
    (FILE, "A sentence that is nowhere in the file.", "not found"),
    ("", T1, "not found"),
]


@pytest.mark.parametrize("text, passage, verdict", CASES)
def test_the_reader_gives_the_drift_tools_verdict(text, passage, verdict):
    assert readcheck.reader_of(text)(passage)[0] == verdict
    assert readcheck.reader_of(text)(passage) == drift().reader_of(text)(passage)


def test_the_lists_of_special_passages_are_the_drift_tools_and_exist_in_the_corpus():
    tool = drift()
    data = json.loads((ROOT / "corpus" / "passages.json").read_text(encoding="utf-8"))
    by_id = {p["id"]: p for p in data["passages"]}
    host = lambda pid: by_id[pid]["source"] and data["sources"][by_id[pid]["source"]]["url"].split("/")[2].lower()  # noqa: E731
    assert readcheck.LIVE_HOSTS == tool.LIVE_HOSTS
    assert readcheck.READER_ARTEFACTS == set(tool.READER_ARTEFACTS)
    assert readcheck.UNREADABLE == {pid for pid in tool.cc.VISUAL if host(pid) in tool.LIVE_HOSTS}
    assert (readcheck.READER_ARTEFACTS | readcheck.UNREADABLE) <= set(by_id)


# --- the reading of one file ---------------------------------------------------------------------------------------------

def test_a_file_that_has_every_passage_is_read_once():
    s = Scrape({SBI: got()})
    out = read_passages(s, SBI, passages(T1, T2, T3))
    assert (out["failed"], out["bad"], out["unread"], out["credits"]) == (None, [], [], 1)
    assert s.urls == [SBI]


def test_a_passage_with_a_changed_number_is_bad_once_three_readings_agree():
    s = Scrape({SBI: got(FILE.replace("15,00,000", "20,00,000"), credits=2)})
    out = read_passages(s, SBI, passages(T1, T2))
    assert (out["failed"], out["bad"], out["credits"]) == (None, ["t.1"], 6)
    assert len(s.urls) == 3


def test_a_passage_missed_in_one_reading_but_found_in_the_next_is_not_bad():
    s = Scrape({SBI: [got(NO_T2), got()]})
    out = read_passages(s, SBI, passages(T1, T2))
    assert (out["failed"], out["bad"], out["credits"]) == (None, [], 2)
    assert len(s.urls) == 2


def test_a_passage_in_no_reading_is_bad_and_the_others_are_not():
    out = read_passages(Scrape({SBI: got(NO_T2)}), SBI, passages(T1, T2, T3))
    assert (out["failed"], out["bad"], out["unread"]) == (None, ["t.2"], [])


def test_a_passage_the_reader_flattens_is_unread_never_bad_and_costs_no_second_reading(monkeypatch):
    monkeypatch.setattr(readcheck, "UNREADABLE", {"t.2"})
    s = Scrape({SBI: got(NO_T2)})
    out = read_passages(s, SBI, passages(T1, T2))
    assert (out["failed"], out["bad"], out["unread"], len(s.urls)) == (None, [], ["t.2"], 1)


def test_a_passage_the_reader_is_known_to_misread_is_unread_when_missed_and_nothing_when_read(monkeypatch):
    monkeypatch.setattr(readcheck, "READER_ARTEFACTS", {"t.2"})
    s = Scrape({SBI: got(NO_T2)})
    out = read_passages(s, SBI, passages(T1, T2))
    assert (out["failed"], out["bad"], out["unread"], len(s.urls)) == (None, [], ["t.2"], 1)  # no second reading just for it
    out = read_passages(Scrape({SBI: got()}), SBI, passages(T1, T2))
    assert (out["bad"], out["unread"]) == ([], [])


def test_a_file_with_only_passages_that_cannot_be_read_is_not_asked_for(monkeypatch):
    monkeypatch.setattr(readcheck, "UNREADABLE", {"t.1"})
    s = Scrape({})
    out = read_passages(s, SBI, passages(T1))
    assert (s.urls, out["unread"], out["credits"], out["failed"]) == ([], ["t.1"], 0, None)


def test_a_first_read_that_fails_is_no_verdict():
    s = Scrape({SBI: WatchError("status", 401)})
    out = read_passages(s, SBI, passages(T1))
    assert (out["failed"], out["bad"], out["unread"], out["credits"], len(s.urls)) == ("first_read", [], [], 0, 1)


def test_a_later_read_that_fails_while_a_passage_is_still_missing_is_no_verdict_not_a_bad_passage():
    out = read_passages(Scrape({SBI: [got(NO_T2), WatchError("timeout")]}), SBI, passages(T1, T2))
    assert (out["failed"], out["bad"], out["credits"]) == ("later_read", [], 1)


def test_a_credit_budget_that_runs_out_while_a_passage_is_missing_is_no_verdict_not_a_bad_passage():
    s = Scrape({SBI: got(NO_T2, credits=5)})
    out = read_passages(s, SBI, passages(T1, T2), budget=5)
    assert (out["failed"], out["bad"], out["credits"], len(s.urls)) == ("budget", [], 5, 1)


@pytest.mark.parametrize("text", ["", "Access denied. Your request was blocked.", "   \n"])
def test_a_reply_with_none_of_the_files_words_is_no_verdict_not_a_page_of_bad_passages(text):
    s = Scrape({SBI: got(text)})
    out = read_passages(s, SBI, passages(T1, T2))
    assert (out["failed"], out["bad"], out["credits"], len(s.urls)) == ("nothing_found", [], 3, 3)


def test_a_reply_that_has_the_words_but_other_numbers_is_the_file_read_and_a_bad_passage():
    out = read_passages(Scrape({SBI: got(FILE.replace("15,00,000", "20,00,000"))}), SBI, passages(T1))
    assert (out["failed"], out["bad"]) == (None, ["t.1"])


# --- a run over the corpus -----------------------------------------------------------------------------------------------

def test_only_the_sbi_and_hdfc_files_are_read_and_the_others_never_go_to_olostep():
    c, s, _ = make(GOOD)
    c.run_once()
    assert sorted(s.urls) == sorted([SBI, HDFC])
    assert set(c.status()["live"]) == {"sbi-forms", "hdfc-i-a"}


def test_a_run_dates_each_source_by_the_day_in_india_and_lists_what_it_did_not_find():
    c, _, _ = make({SBI: got(NO_T2), HDFC: got()}, now=LATE_NIGHT)
    c.run_once()
    assert c.status()["live"] == {"sbi-forms": {"date": "2026-12-03", "bad": ["sbi-forms.2"], "unread": []},
                                  "hdfc-i-a": {"date": "2026-12-03", "bad": [], "unread": []}}  # 20:00 UTC is already the next day in India


def test_a_run_asks_for_the_credit_balance_first_and_reads_nothing_under_the_floor(caplog):
    caplog.set_level(logging.DEBUG)
    c, s, _ = make(GOOD, left=999, floor=1000)
    c.run_once()
    assert s.urls == [] and c.status()["live"] == {}
    assert "floor" in caplog.text
    c, s, _ = make(GOOD, left=1000, floor=1000)
    c.run_once()
    assert len(s.urls) == 2  # at the floor is enough


@pytest.mark.parametrize("left", [None, True, "5000", float("nan"), -1, [5000]])
def test_a_balance_that_is_not_a_number_of_credits_reads_nothing(left):
    c, s, _ = make(GOOD, left=left)
    c.run_once()
    assert s.urls == []


def test_a_balance_that_cannot_be_read_reads_nothing_and_the_log_names_the_kind_only(caplog):
    caplog.set_level(logging.DEBUG)

    def broken():
        raise RuntimeError(f"boom {KEY} {SBI}")

    c, s, _ = make(GOOD, left=broken)
    c.run_once()
    assert s.urls == [] and "RuntimeError" in caplog.text
    for secret in (KEY, SBI, "boom"):
        assert secret not in caplog.text


def test_a_run_stops_at_its_cap_and_says_which_source_it_stopped_before(caplog):
    caplog.set_level(logging.DEBUG)
    c, s, _ = make(GOOD, per_run=1)
    c.run_once()
    assert s.urls == [SBI] and set(c.status()["live"]) == {"sbi-forms"}
    assert "hdfc-i-a" in caplog.text and HDFC not in caplog.text


def test_a_failed_read_keeps_the_last_reading_of_that_source_and_the_others_move_on():
    c, _, clock = make(GOOD)
    c.run_once()
    clock.now = NOW + DAY
    c.scrape = Scrape({SBI: WatchError("status", 500), HDFC: got()})
    c.run_once()
    live = c.status()["live"]
    assert live["sbi-forms"]["date"] == "2026-12-03" and live["hdfc-i-a"]["date"] == "2026-12-04"


def test_a_reading_older_than_three_days_claims_nothing():
    c, _, clock = make(GOOD)
    c.run_once()
    clock.now = NOW + 3 * DAY
    assert set(c.status()["live"]) == {"sbi-forms", "hdfc-i-a"}
    clock.now = NOW + 3 * DAY + 1
    assert c.status()["live"] == {}


def test_a_passage_that_reads_differently_is_one_warning_with_the_ids_and_no_text_or_address(caplog):
    caplog.set_level(logging.DEBUG)
    c, _, _ = make({SBI: got(NO_T2 + "MARKER-TEXT"), HDFC: got()})
    c.run_once()
    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warnings) == 1 and "sbi-forms.2" in warnings[0].getMessage()
    for secret in (SBI, HDFC, "MARKER-TEXT", FILE[:30]):
        assert secret not in caplog.text


def test_a_run_never_raises_whatever_the_transport_does(caplog):
    caplog.set_level(logging.DEBUG)
    c, _, _ = make({SBI: RuntimeError(f"boom {KEY}"), HDFC: ValueError("bad")})
    c.run_once()
    assert c.status()["live"] == {} and "RuntimeError" in caplog.text and KEY not in caplog.text


def test_without_a_transport_a_run_does_nothing_and_the_hand_record_is_still_served():
    hand = {"icici-annex-1": {"date": "2026-12-03", "how": "copy"}}
    c = Checks(corpus(), hand, None, None)
    c.run_once()
    assert c.status() == {"live": {}, "hand": hand, "titles": TITLES}


def test_the_status_holds_ids_and_dates_and_nothing_of_the_files():
    c, _, _ = make({SBI: got(NO_T2 + "MARKER-TEXT"), HDFC: got()})
    c.run_once()
    said = json.dumps(c.status())
    assert "MARKER-TEXT" not in said and "http" not in said


def test_the_status_names_every_source_by_its_title_in_the_corpus_order_so_the_page_can_list_them_all():
    c, _, _ = make({SBI: got(), HDFC: got()})
    c.run_once()
    assert c.status()["titles"] == TITLES and list(c.status()["titles"]) == list(TITLES)  # the ones no check is on record for as well


# --- the job -------------------------------------------------------------------------------------------------------------

def test_the_job_waits_then_reads_then_waits_a_day_and_survives_a_run_that_fails():
    runs, sleeps = [], []

    class Stop(Exception):
        pass

    def sleep(seconds):
        sleeps.append(seconds)
        if len(sleeps) == 3:
            raise Stop

    c = Checks(corpus(), {}, None, None)

    def run():
        runs.append(1)
        if len(runs) == 1:
            raise RuntimeError("a run that fails")

    c.run_once = run
    with pytest.raises(Stop):
        c.loop(sleep)
    assert sleeps == [readcheck.FIRST_DELAY, readcheck.EVERY, readcheck.EVERY] and len(runs) == 2


# --- what the author looked at by hand -----------------------------------------------------------------------------------

def record(tmp_path, content):
    f = tmp_path / "hand.json"
    f.write_text(content if isinstance(content, str) else json.dumps(content), encoding="utf-8")
    return f


def test_the_hand_record_gives_each_source_its_date_and_how_it_was_looked_at(tmp_path):
    want = {"icici-annex-1": {"date": "2026-12-03", "how": "copy"}, "rbi-page": {"date": "2026-12-02", "how": "page"}}
    assert readcheck.hand_record(record(tmp_path, want), corpus(), today="2026-12-03") == want


@pytest.mark.parametrize("bad", [
    {"sbi-forms": {"date": "2026-12-03", "how": "copy"}},         # a source Olostep reads: its reading is the check
    {"nowhere": {"date": "2026-12-03", "how": "copy"}},           # not a source of the corpus
    {"icici-annex-1": {"date": "2026-12-04", "how": "copy"}},     # in the future
    {"icici-annex-1": {"date": "2026-13-01", "how": "copy"}},     # not a day
    {"icici-annex-1": {"date": "20261203", "how": "copy"}},       # not written the one way
    {"icici-annex-1": {"date": "3 Dec 2026", "how": "copy"}},
    {"icici-annex-1": {"date": "2026-12-03", "how": "glance"}},   # not a way the page has words for
    {"icici-annex-1": {"date": "2026-12-03", "how": "copy", "note": "x"}},
    {"icici-annex-1": "2026-12-03"},
    {"icici-annex-1": {"date": "2026-12-03"}},
    [], "text", None,
])
def test_a_hand_record_that_claims_what_it_cannot_is_refused(tmp_path, bad):
    with pytest.raises(ValueError):
        readcheck.hand_record(record(tmp_path, json.dumps(bad)), corpus(), today="2026-12-03")


def test_a_hand_record_that_is_not_json_is_refused(tmp_path):
    with pytest.raises(ValueError):
        readcheck.hand_record(record(tmp_path, "{not json"), corpus(), today="2026-12-03")


def test_the_shipped_hand_record_is_valid_and_names_no_source_olostep_reads():
    data = json.loads((ROOT / "corpus" / "passages.json").read_text(encoding="utf-8"))
    got_ = readcheck.hand_record(ROOT / "corpus" / "checked-by-hand.json", data)
    assert got_ and all(data["sources"][sid]["url"].split("/")[2].lower() not in readcheck.LIVE_HOSTS for sid in got_)


# --- what it is made from ------------------------------------------------------------------------------------------------

def env(**over):
    return {"OLOSTEP_API_KEY": f"  {KEY}  ", "OLOSTEP_DAILY_READ": "1"} | over


class Threads:
    def __init__(self):
        self.made = []

    def __call__(self, target=None, daemon=None, name=None, **kw):
        self.made.append((target, daemon))
        return self

    def start(self):
        self.made.append("started")


@pytest.fixture
def threads(monkeypatch):
    t = Threads()
    monkeypatch.setattr(readcheck.threading, "Thread", t)
    return t


def test_without_a_key_there_is_no_job_and_the_hand_record_is_still_served(threads):
    hand = {"icici-annex-1": {"date": "2026-12-03", "how": "copy"}}
    c = readcheck.from_env({}, data=corpus(), hand=hand)
    assert threads.made == [] and c.scrape is None and c.status() == {"live": {}, "hand": hand, "titles": TITLES}


def test_a_key_alone_starts_no_job_because_a_read_spends_credits_and_has_its_own_switch(threads):
    c = readcheck.from_env(env(OLOSTEP_DAILY_READ=""), data=corpus(), hand={})
    assert threads.made == [] and c.scrape is None
    assert readcheck.from_env({"OLOSTEP_API_KEY": KEY}, data=corpus(), hand={}).scrape is None


@pytest.mark.parametrize("bad", ["SECRET MARKER", "SECRET\r\nX-Y: z", "SECRET-k\xe9y", "SECRET\tMARKER"])
def test_a_key_that_cannot_go_in_a_header_leaves_the_job_off_and_is_never_logged(threads, caplog, bad):
    caplog.set_level(logging.DEBUG)
    c = readcheck.from_env(env(OLOSTEP_API_KEY=bad), data=corpus(), hand={})
    assert threads.made == [] and c.scrape is None
    assert "SECRET" not in caplog.text and "OLOSTEP_API_KEY" in caplog.text


def test_with_a_key_and_the_switch_the_job_is_a_daemon_thread_over_the_olostep_transport(threads, monkeypatch):
    seen = []
    monkeypatch.setattr(readcheck, "olostep_scrape", lambda key, **kw: seen.append(("scrape", key, kw)) or (lambda url: pytest.fail("read")))
    monkeypatch.setattr(readcheck, "olostep_credits", lambda key, **kw: seen.append(("credits", key, kw)) or (lambda: pytest.fail("read")))
    c = readcheck.from_env(env(), data=corpus(), hand={})
    assert seen == [("scrape", KEY, {}), ("credits", KEY, {})]
    assert threads.made == [(c.loop, True), "started"]


def test_the_job_is_not_started_when_a_test_says_so(threads):
    readcheck.from_env(env(), data=corpus(), hand={}, start=False)
    assert threads.made == []


def test_the_key_goes_only_to_olostep_over_tls_unless_a_test_says_otherwise():
    import inspect
    for fn in (readcheck.olostep_scrape, readcheck.olostep_credits):
        p = inspect.signature(fn).parameters
        assert (p["host"].default, p["port"].default, p["tls"].default) == ("api.olostep.com", 443, True)


def test_the_shipped_files_are_what_the_job_reads_when_none_are_given(threads):
    c = readcheck.from_env({}, start=False)
    data = json.loads((ROOT / "corpus" / "passages.json").read_text(encoding="utf-8"))
    assert set(c.status()["hand"]) <= set(data["sources"]) and c.status()["hand"]
    assert c.status()["titles"] == {sid: src["title"] for sid, src in data["sources"].items()} and c.status()["titles"]


# --- the transport, against a stub on this machine -----------------------------------------------------------------------

SCRAPES, BALANCE = ("POST", "/v1/scrapes"), ("GET", "/user/credits/info")


class Stub:
    """A tiny HTTP server on 127.0.0.1 that answers by (method, path) and records each request as (method, path, headers, body)."""

    def __init__(self, answers, delay=0.0):
        self.requests, self.answers, self.delay = [], answers, delay
        stub = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def any(self):
                body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
                stub.requests.append((self.command, self.path, self.headers, body))
                time.sleep(stub.delay)
                status, reply = stub.answers.get((self.command, self.path), (404, b"{}"))
                self.send_response(status)
                self.send_header("Content-Length", str(len(reply)))
                self.end_headers()
                self.wfile.write(reply)

            do_GET = do_POST = any

            def log_message(self, *args):
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()


@pytest.fixture
def stub():
    made = []

    def make_one(answers=None, **kw):
        made.append(Stub(answers or {}, **kw))
        return made[-1]

    yield make_one
    for s in made:
        s.server.shutdown()
        s.server.server_close()


def said(text=FILE, credits=1, cached=False):
    return json.dumps({"result": {"markdown_content": text}, "credits_consumed": credits, "from_cache": cached}).encode()


def scraper(s, **kw):
    return readcheck.olostep_scrape(KEY, host="127.0.0.1", port=s.port, tls=False, **kw)


def balance(s, **kw):
    return readcheck.olostep_credits(KEY, host="127.0.0.1", port=s.port, tls=False, **kw)


def test_a_scrape_posts_the_address_with_the_key_as_a_bearer_and_gives_back_the_text_and_the_credits(stub):
    s = stub({SCRAPES: (200, said(credits=2))})
    assert scraper(s)(SBI) == {"markdown": FILE, "credits": 2}
    (method, path, headers, body), = s.requests
    assert (method, path) == ("POST", "/v1/scrapes")
    assert json.loads(body) == {"url_to_scrape": SBI, "formats": ["markdown"]}
    assert headers["Authorization"] == "Bearer " + KEY and headers["Content-Type"] == "application/json"
    assert headers["User-Agent"] and headers["Cookie"] is None and KEY.encode() not in body


@pytest.mark.parametrize("url", [
    ICICI, RBI, "http://sbi.bank.in/a.pdf", "https://sbi.bank.in.evil.example/a.pdf", "https://sbi.bank.in@evil.example/a.pdf",
    "https://sbi.bank.in:8443/a.pdf", "https://evil.example/?u=https://sbi.bank.in/a.pdf", "file:///etc/passwd", "sbi.bank.in/a.pdf", ""])
def test_a_scrape_refuses_an_address_that_is_not_a_file_on_sbi_or_hdfc_before_any_request(stub, url):
    s = stub({SCRAPES: (200, said())})
    with pytest.raises(ValueError):
        scraper(s)(url)
    assert s.requests == []


def test_a_scrape_with_no_credit_count_in_the_reply_is_taken_to_have_cost_one(stub):
    s = stub({SCRAPES: (200, json.dumps({"result": {"markdown_content": FILE}}).encode())})
    assert scraper(s)(SBI)["credits"] == 1


def test_a_reply_from_olosteps_cache_is_a_failed_read_because_it_may_be_older_than_today(stub):
    with pytest.raises(WatchError) as e:
        scraper(stub({SCRAPES: (200, said(cached=True))}))(SBI)
    assert e.value.kind == "cached"


@pytest.mark.parametrize("body", [b"not json", b"{}", b'{"result": null}', b'{"result": {}}', b'{"result": {"markdown_content": 5}}', b"[]"])
def test_a_reply_with_no_text_is_a_bad_reply(stub, body):
    with pytest.raises(WatchError) as e:
        scraper(stub({SCRAPES: (200, body)}))(SBI)
    assert e.value.kind == "bad_reply"


@pytest.mark.parametrize("status", [301, 401, 402, 403, 404, 429, 500, 503])
def test_a_scrape_that_is_not_200_is_an_error_with_the_status_and_nothing_of_the_reply(stub, status):
    s = stub({SCRAPES: (status, f"BODY-MARKER {KEY}".encode())})
    with pytest.raises(WatchError) as e:
        scraper(s)(SBI)
    assert (e.value.kind, e.value.status) == ("status", status)
    for secret in (KEY, "BODY-MARKER", SBI, "127.0.0.1"):
        assert secret not in str(e.value) and secret not in repr(e.value)


def test_a_scrape_reply_larger_than_the_page_watchs_cap_is_still_read(stub):
    big = "word " * 130_000  # about 650 KB, more than a monitor's events ever are
    assert len(scraper(stub({SCRAPES: (200, said(big))}))(SBI)["markdown"]) == len(big)


def test_a_scrape_reply_over_the_page_cap_is_a_bad_reply(stub):
    with pytest.raises(WatchError) as e:
        scraper(stub({SCRAPES: (200, said("x" * (readcheck.MAX_PAGE + 10)))}))(SBI)
    assert e.value.kind == "bad_reply"


def test_a_scrape_that_is_too_slow_is_a_timeout(stub):
    with pytest.raises(WatchError) as e:
        scraper(stub({SCRAPES: (200, said())}, delay=1.5), timeout=0.2)(SBI)
    assert e.value.kind == "timeout"


def test_a_scrape_waits_longer_than_olostep_took_on_the_live_files():
    # 5 Dec 2026: through Olostep one SBI file took 63 s and one HDFC file 51 s (the same files timed out at 60 s in the host's log:
    # "daily read: no verdict for sbi-forms: first_read timeout"), so the plan page got no reading for them.
    import inspect
    assert inspect.signature(readcheck.olostep_scrape).parameters["timeout"].default >= 150


def test_the_credit_count_is_one_get_with_the_key_and_the_number_in_the_reply(stub):
    s = stub({BALANCE: (200, json.dumps({"credits": 4695, "allow_usage": True, "breakdown": []}).encode())})
    assert balance(s)() == 4695
    (method, path, headers, body), = s.requests
    assert (method, path, body) == ("GET", "/user/credits/info", b"")
    assert headers["Authorization"] == "Bearer " + KEY and headers["Cookie"] is None


def test_a_credit_count_may_be_a_fraction():
    assert readcheck.credit_count({"credits": 4694.5}) == 4694.5


@pytest.mark.parametrize("body", [b'{"credits": -1}', b'{"credits": true}', b'{"credits": "5"}', b'{"credits": null}', b"{}", b"[]", b"nope",
                                  b'{"credits": 1e999}', b'{"credits": NaN}'])
def test_a_credit_count_that_is_not_a_number_of_credits_is_a_bad_reply(stub, body):
    with pytest.raises(WatchError) as e:
        balance(stub({BALANCE: (200, body)}))()
    assert e.value.kind == "bad_reply"


def test_the_credit_count_fails_with_the_status_alone(stub):
    with pytest.raises(WatchError) as e:
        balance(stub({BALANCE: (401, f"BODY-MARKER {KEY}".encode())}))()
    assert (e.value.kind, e.value.status) == ("status", 401) and "BODY-MARKER" not in repr(e.value)
