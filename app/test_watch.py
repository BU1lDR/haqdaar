"""The page watch (app/watch.py): what Olostep's change monitors say about the pages each bank's papers come from. ASCII only.
No test reaches any address but this machine (a guard fails one that tries) and no real key or monitor is used."""
import http.server
import inspect
import json
import logging
import socket
import threading
import time
from typing import get_args

import pytest

from app import watch
from app.watch import Watch, WatchError
from contract.models import Bank

KEY = "OLO-SECRET-KEY-123"
SBI, HDFC1, HDFC2, ICICI = "monitor_aaaaaa1111", "monitor_bbbbbb2222", "monitor_cccccc3333", "monitor_dddddd4444"  # made up
BANKS = {"sbi": [SBI], "hdfc": [HDFC1, HDFC2], "icici": [ICICI]}
ALL = (SBI, HDFC1, HDFC2, ICICI)

FIRST = 1796122753       # 2026-12-01 10:59:13 UTC: the first look, 16:29 in India
LATER = 1796191635       # 2026-12-02 06:07:15 UTC: a daily check, 11:37 in India
LATE_NIGHT = 1796241600  # 2026-12-02 20:00:00 UTC: already 3 Dec at 01:30 in India
NOW = LATER + 3600
DAY = 86400


@pytest.fixture(autouse=True)
def only_this_machine(monkeypatch):
    real = socket.socket.connect

    def connect(self, address):
        if not (isinstance(address, tuple) and address[0] == "127.0.0.1"):
            raise AssertionError("network access attempted")
        return real(self, address)

    monkeypatch.setattr(socket.socket, "connect", connect)


def event(created, changed=False):
    """One row as Olostep sends it, with the free text and the address that this app must never read."""
    return {"id": "evt_1", "run_id": "run_1", "created": created, "changed": changed,
            "summary": "SUMMARY-MARKER", "snapshot_url": "https://example.org/SNAPSHOT-MARKER"}


def reply(*events):
    return {"data": list(events), "has_more": False, "next_cursor": None, "status": "all", "total_count": len(events)}


class Fake:
    """Stands in for the transport: one reply (or one error to raise) per monitor id, and a record of the calls."""

    def __init__(self, replies):
        self.replies, self.calls = dict(replies), []

    def __call__(self, monitor):
        self.calls.append(monitor)
        got = self.replies[monitor]
        if isinstance(got, Exception):
            raise got
        return got


class Clock:
    def __init__(self, now):
        self.now = now

    def __call__(self):
        return self.now


def quiet(**over):
    """Every monitor has its first look and one daily check, and has seen no change."""
    return {m: reply(event(LATER), event(FIRST)) for m in ALL} | over


def make(replies, now=NOW):
    fake, clock = Fake(replies), Clock(now)
    return Watch(fake, BANKS, clock=clock), fake, clock


# --- what a bank is said to be -------------------------------------------------------------------------------------------

def test_a_bank_nothing_changed_on_is_ok_with_its_last_check_and_its_first_look():
    w, _, _ = make(quiet())
    assert w.status() == {bank: {"state": "ok", "date": "2026-12-02", "since": "2026-12-01"} for bank in BANKS}


def test_a_changed_row_makes_the_bank_changed_dated_by_the_day_in_india_whatever_the_order_of_rows():
    w, _, _ = make(quiet(**{SBI: reply(event(LATER), event(LATE_NIGHT, True), event(FIRST))}), now=LATE_NIGHT + 3600)
    got = w.status()
    assert got["sbi"] == {"state": "changed", "date": "2026-12-03"}  # 20:00 UTC is already the next day in India
    assert got["icici"]["state"] == "ok"


def test_the_latest_change_is_the_one_dated():
    w, _, _ = make(quiet(**{SBI: reply(event(LATE_NIGHT, True), event(LATER, True), event(FIRST))}), now=LATE_NIGHT + 60)
    assert w.status()["sbi"] == {"state": "changed", "date": "2026-12-03"}


def test_a_bank_with_two_monitors_is_dated_by_the_older_last_check_and_the_later_first_look():
    w, _, _ = make(quiet(**{HDFC1: reply(event(LATER), event(FIRST)), HDFC2: reply(event(LATE_NIGHT), event(LATER))}), now=LATE_NIGHT + 60)
    assert w.status()["hdfc"] == {"state": "ok", "date": "2026-12-02", "since": "2026-12-02"}


def test_a_bank_is_changed_when_only_one_of_its_monitors_saw_a_change_and_the_other_failed():
    w, _, _ = make(quiet(**{HDFC1: reply(event(LATER, True), event(FIRST)), HDFC2: WatchError("network")}))
    assert w.status()["hdfc"] == {"state": "changed", "date": "2026-12-02"}


def test_a_bank_makes_no_ok_claim_while_one_of_its_monitors_has_not_been_read():
    w, _, _ = make(quiet(**{HDFC2: WatchError("network")}))
    got = w.status()
    assert "hdfc" not in got
    assert got["sbi"]["state"] == "ok" and got["icici"]["state"] == "ok"  # the others are not held back


def test_a_monitor_with_no_rows_makes_no_claim():
    w, _, _ = make(quiet(**{SBI: reply()}))
    assert "sbi" not in w.status()


def test_a_check_more_than_four_days_old_makes_no_ok_claim():
    w, _, clock = make(quiet(), now=LATER + 4 * DAY - 1)
    assert set(w.status()) == set(BANKS)
    clock.now = LATER + 4 * DAY + 1
    assert w.status() == {}  # read again, and the rows are the same old ones


def test_a_change_already_seen_stays_shown_when_later_reads_fail_and_however_old_it_gets():
    w, fake, clock = make(quiet(**{SBI: reply(event(LATE_NIGHT, True), event(FIRST))}), now=LATE_NIGHT + 3600)
    assert w.status()["sbi"]["state"] == "changed"
    fake.replies = {m: WatchError("network") for m in ALL}
    clock.now += 30 * DAY
    got = w.status()
    assert got["sbi"] == {"state": "changed", "date": "2026-12-03"}
    assert "icici" not in got  # its last check is a month old


def test_nothing_is_claimed_before_anything_has_been_read():
    w, _, _ = make({m: WatchError("network") for m in ALL})
    assert w.status() == {}


# --- what is read from a reply -------------------------------------------------------------------------------------------

BAD_ROWS = [{"created": str(LATER), "changed": False}, {"created": LATER + 0.5, "changed": False}, {"created": True, "changed": False},
            {"created": -5, "changed": False}, {"created": 0, "changed": False}, {"created": LATER, "changed": "true"},
            {"created": LATER, "changed": 1}, {"created": LATER, "changed": None}, {"created": LATER}, {"changed": True},
            "text", 7, None, [LATER, True]]


@pytest.mark.parametrize("bad", BAD_ROWS)
def test_a_row_that_is_not_a_whole_time_and_a_true_or_false_is_skipped(bad):
    w, _, _ = make(quiet(**{SBI: reply(bad, event(LATER))}))
    assert w.status()["sbi"]["state"] == "ok"  # the good row beside it is still read
    w, _, _ = make(quiet(**{SBI: reply(bad)}))
    assert "sbi" not in w.status()  # on its own it proves nothing


@pytest.mark.parametrize("bad", [None, [], "x", 5, {}, {"data": None}, {"data": {}}, {"data": "x"}])
def test_a_reply_that_is_not_a_list_of_rows_makes_no_claim(bad):
    w, _, _ = make(quiet(**{SBI: bad}))
    assert "sbi" not in w.status()


def test_only_a_state_and_dates_leave_the_watch_never_a_summary_an_address_or_an_id():
    w, _, _ = make(quiet())
    text = json.dumps(w.status())
    for marker in ("SUMMARY-MARKER", "SNAPSHOT-MARKER", "example.org", "evt_1", "run_1", *ALL):
        assert marker not in text
    assert {k for v in w.status().values() for k in v} == {"state", "date", "since"}


# --- when it reads -------------------------------------------------------------------------------------------------------

def test_a_reading_is_kept_for_the_ttl_and_read_again_after_it():
    w, fake, clock = make(quiet())
    w.status()
    w.status()
    assert sorted(fake.calls) == sorted(ALL)  # one read of each monitor, however many asks
    clock.now += watch.TTL - 1
    w.status()
    assert len(fake.calls) == 4
    clock.now += 2
    w.status()
    assert len(fake.calls) == 8


def test_a_failed_read_is_tried_again_after_the_retry_wait_and_not_before():
    w, fake, clock = make(quiet(**{SBI: WatchError("network")}))
    w.status()
    clock.now += watch.RETRY - 1
    w.status()
    assert len(fake.calls) == 4
    clock.now += 2
    w.status()
    assert len(fake.calls) == 8
    assert watch.RETRY < watch.TTL


def test_the_monitors_are_read_together_so_a_refresh_takes_as_long_as_the_slowest():
    barrier = threading.Barrier(len(ALL), timeout=5)  # a read that waited for the one before it would time this out

    def fetch(monitor):
        barrier.wait()
        return reply(event(LATER), event(FIRST))

    assert set(Watch(fetch, BANKS, clock=Clock(NOW)).status()) == set(BANKS)


def test_only_one_ask_reads_and_the_others_get_the_last_reading_at_once():
    gate, inside, calls = threading.Event(), threading.Event(), []

    def slow(monitor):
        calls.append(monitor)
        inside.set()
        gate.wait(5)
        return reply(event(LATER), event(FIRST))

    w = Watch(slow, BANKS, clock=Clock(NOW))
    first = threading.Thread(target=w.status)
    first.start()
    assert inside.wait(5)
    assert w.status() == {}  # not waited for, and nothing has been read yet
    gate.set()
    first.join(5)
    assert not first.is_alive() and len(calls) == len(ALL)  # the second ask started no read of its own
    assert set(w.status()) == set(BANKS)


def test_a_failed_read_is_logged_by_bank_and_kind_only(caplog):
    caplog.set_level(logging.DEBUG)
    w, _, _ = make(quiet(**{SBI: WatchError("status", 401), ICICI: RuntimeError(f"boom {KEY} {ICICI}")}))
    w.status()
    assert "sbi" in caplog.text and "401" in caplog.text and "RuntimeError" in caplog.text
    for secret in (KEY, SBI, ICICI, "boom"):
        assert secret not in caplog.text


# --- what it is made from ------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("bad", ["", "monitor_", "../etc", "monitor_x/../y", "monitor_AAAA1111", "monitor_aaaaaa1111?x=1",
                                 "monitor_aaaaaa1111\r\n", "monitor_aaaaaa1111 ", "sbi"])
def test_a_monitor_id_that_is_not_a_plain_monitor_name_is_refused(bad):
    with pytest.raises(ValueError):
        Watch(Fake({}), {"sbi": [bad]})


def test_a_bank_with_no_monitor_is_refused():
    with pytest.raises(ValueError):
        Watch(Fake({}), {"sbi": []})


def test_the_shipped_monitor_list_covers_the_three_banks_with_well_formed_ids_used_once():
    banks = watch.load_banks()
    assert set(banks) == set(get_args(Bank))
    ids = [i for listed in banks.values() for i in listed]
    assert all(watch.ID.fullmatch(i) for i in ids) and len(set(ids)) == len(ids)
    assert len(banks["hdfc"]) == 2  # the forms page and the rates page


def test_without_a_key_there_is_no_watch():
    assert watch.from_env({}) is None
    assert watch.from_env({"OLOSTEP_API_KEY": "   "}) is None


@pytest.mark.parametrize("bad", ["SECRET MARKER", "SECRET\r\nX-Y: z", "SECRET-k\xe9y", "SECRET\tMARKER"])
def test_a_key_that_cannot_go_in_a_header_leaves_the_watch_off_and_is_never_logged(bad, caplog):
    caplog.set_level(logging.DEBUG)
    assert watch.from_env({"OLOSTEP_API_KEY": bad}) is None
    assert "SECRET" not in caplog.text and "OLOSTEP_API_KEY" in caplog.text  # the name is said, never the value


def test_with_a_key_there_is_a_watch_over_the_shipped_monitors_and_nothing_is_read_yet(monkeypatch):
    seen = []
    monkeypatch.setattr(watch, "olostep_fetch", lambda key, **kw: seen.append((key, kw)) or (lambda monitor: pytest.fail("read")))
    got = watch.from_env({"OLOSTEP_API_KEY": f"  {KEY}  "})
    assert isinstance(got, Watch) and seen == [(KEY, {})]


def test_the_key_goes_only_to_olostep_over_tls_unless_a_test_says_otherwise():
    p = inspect.signature(watch.olostep_fetch).parameters
    assert (p["host"].default, p["port"].default, p["tls"].default) == ("api.olostep.com", 443, True)


# --- the transport, against a stub on this machine -----------------------------------------------------------------------

class Stub:
    """A tiny HTTP server on 127.0.0.1 that answers every GET the same way and records the requests."""

    def __init__(self, status=200, body=b"{}", delay=0.0):
        self.requests, self.status, self.body, self.delay = [], status, body, delay
        stub = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                stub.requests.append((self.path, self.headers))
                time.sleep(stub.delay)
                self.send_response(stub.status)
                self.send_header("Content-Length", str(len(stub.body)))
                self.end_headers()
                self.wfile.write(stub.body)

            def log_message(self, *args):
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()


@pytest.fixture
def stub():
    made = []

    def make_one(**kw):
        made.append(Stub(**kw))
        return made[-1]

    yield make_one
    for s in made:
        s.server.shutdown()
        s.server.server_close()


def fetcher(s, **kw):
    return watch.olostep_fetch(KEY, host="127.0.0.1", port=s.port, tls=False, **kw)


def test_the_transport_makes_one_get_with_the_key_as_a_bearer_and_returns_the_json(stub):
    s = stub(body=json.dumps(reply(event(LATER))).encode())
    assert fetcher(s)(SBI) == reply(event(LATER))
    (path, headers), = s.requests
    assert path == f"/v1/monitors/{SBI}/events?limit=100"
    assert headers["Authorization"] == "Bearer " + KEY
    assert headers["User-Agent"] and headers["Cookie"] is None


def test_the_transport_refuses_an_id_that_is_not_a_monitor_name_before_any_request(stub):
    s = stub()
    with pytest.raises(ValueError):
        fetcher(s)("../v1/credits")
    assert s.requests == []


@pytest.mark.parametrize("status", [301, 302, 401, 403, 404, 429, 500, 503])
def test_a_reply_that_is_not_200_is_an_error_carrying_the_status_and_nothing_of_the_reply(stub, status):
    s = stub(status=status, body=f"BODY-MARKER {KEY}".encode())
    with pytest.raises(WatchError) as e:
        fetcher(s)(SBI)
    assert (e.value.kind, e.value.status) == ("status", status)
    for secret in (KEY, "BODY-MARKER", SBI, "127.0.0.1"):
        assert secret not in str(e.value) and secret not in repr(e.value)


@pytest.mark.parametrize("body", [b"not json", b"", b"\xff\xfe\x00"])
def test_a_200_that_is_not_json_is_a_bad_reply(stub, body):
    with pytest.raises(WatchError) as e:
        fetcher(stub(body=body))(SBI)
    assert e.value.kind == "bad_reply"


def test_a_reply_over_the_size_cap_is_a_bad_reply(stub):
    with pytest.raises(WatchError) as e:
        fetcher(stub(body=b"[" + b"1," * watch.MAX_REPLY + b"1]"))(SBI)
    assert e.value.kind == "bad_reply"


def test_a_server_that_is_too_slow_is_a_timeout(stub):
    with pytest.raises(WatchError) as e:
        fetcher(stub(delay=1.5), timeout=0.2)(SBI)
    assert e.value.kind == "timeout"


def test_a_refused_connection_is_a_network_error():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]  # free again once the socket is closed
    with pytest.raises(WatchError) as e:
        watch.olostep_fetch(KEY, host="127.0.0.1", port=port, tls=False)(SBI)
    assert e.value.kind == "network"
