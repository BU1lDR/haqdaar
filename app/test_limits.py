"""The caps on the endpoints that call the model: a minute's and a day's allowance for each address, and a day's for the whole site.
ASCII only. A fake clock moves time by hand; no test waits."""
import json
import logging
import re
import threading
import time
from collections import deque
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from starlette.datastructures import Headers

from app import errors, limits
from app.limits import Allowance, ConfigError, PerAddress
from app.main import create_app
from app.test_llm import EMPTY, JSON, NO_PASSAGE, NO_REQUESTS, Recorder

FAKE = "FAKE_SECRET_VALUE_123"  # stands in for a setting's value: it must never show up in an error


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


def request(*forwarded, peer="198.51.100.9"):
    """A request stub whose headers are Starlette's real Headers; each argument is one X-Forwarded-For line."""
    headers = Headers(raw=[(b"x-forwarded-for", line.encode()) for line in forwarded])
    return SimpleNamespace(client=SimpleNamespace(host=peer) if peer else None, headers=headers)


# ---- the window

def test_it_lets_the_allowance_through_then_says_how_long_to_wait():
    clock = Clock()
    cap = PerAddress(2, clock=clock)
    assert [cap.wait(request()), cap.wait(request())] == [0, 0]
    clock.now += 10
    assert cap.wait(request()) == 50  # the oldest request leaves the window 50 s from now


def test_the_window_slides_and_a_turned_away_request_is_not_counted():
    clock = Clock()
    cap = PerAddress(1, clock=clock)
    assert cap.wait(request()) == 0
    clock.now += 30
    assert cap.wait(request()) == 30  # turned away: it must not push the window forward
    clock.now += 30
    assert cap.wait(request()) == 0   # 60 s after the only counted request


def test_addresses_are_counted_apart():
    cap = PerAddress(1, clock=Clock())
    assert cap.wait(request(peer="198.51.100.1")) == 0
    assert cap.wait(request(peer="198.51.100.2")) == 0
    assert cap.wait(request(peer="198.51.100.1")) > 0


def test_the_wait_is_a_whole_number_of_seconds_of_at_least_one():
    clock = Clock()
    cap = PerAddress(1, clock=clock)
    cap.wait(request())
    clock.now += 59.9
    wait = cap.wait(request())
    assert type(wait) is int and wait == 1


def test_a_turn_away_is_never_reported_as_zero_even_when_float_rounding_loses_the_remaining_time():
    # At 1e16 a float cannot hold "+ 1", so time + window - now computes to 0.0 while the window is still open.
    # 0 means "go on" to the caller, so a turned-away request must still report at least one second.
    cap = PerAddress(1, window=1.0, clock=lambda: 1e16)
    assert cap.wait(request()) == 0
    assert cap.wait(request()) >= 1


@pytest.mark.parametrize("window, now", [(60.0, 1000.003), (86400.0, 54862.031)])
def test_the_wait_is_never_longer_than_the_window_even_when_float_rounding_adds_to_it(window, now):
    # The clock ticks every 15.6 ms on Windows, so a second request can see the very time of the first. For these clock values
    # (a machine's uptime in seconds) time + window - now then computes to a hair over the window, and rounding up made it one second more.
    cap = PerAddress(1, window=window, clock=lambda: now)
    assert cap.wait(request()) == 0
    assert cap.wait(request()) == int(window)


def test_too_many_distinct_addresses_fails_closed_and_recovers_when_the_window_passes():
    clock = Clock()
    cap = PerAddress(5, clock=clock, max_keys=3)
    assert [cap.wait(request(peer=f"198.51.100.{n}")) for n in (1, 2, 3)] == [0, 0, 0]
    assert cap.wait(request(peer="198.51.100.4")) > 0   # the table is full of live addresses: the newcomer waits
    assert cap.wait(request(peer="198.51.100.1")) == 0  # one already counted is unaffected
    clock.now += 61
    assert cap.wait(request(peer="198.51.100.4")) == 0  # expired entries are purged to make room


class Yielding(deque):
    """A deque that lets the other threads run right after its length is read: between the check against the allowance and the count.
    (The length is read first, so the caller acts on a number that other threads can make stale.)"""

    def __len__(self):
        n = super().__len__()
        time.sleep(0.001)
        return n


def test_the_allowance_holds_when_many_requests_arrive_at_the_same_moment():
    cap, results = PerAddress(10, clock=lambda: 1000.0), []
    cap._hits["198.51.100.9"] = Yielding()  # the peer address of request()

    def go():
        for _ in range(10):
            results.append(cap.wait(request()))

    threads = [threading.Thread(target=go) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(results) == 80 and results.count(0) == 10


@pytest.mark.parametrize("per_min", [0, -1, 1.5, True, None, "5"])
def test_an_allowance_that_is_not_a_whole_number_of_at_least_one_is_refused_at_construction(per_min):
    with pytest.raises(ValueError):
        PerAddress(per_min)


# ---- which address a request is counted under

def test_a_forwarding_header_is_ignored_unless_proxies_are_trusted():
    assert limits.address(request("203.0.113.7")) == "198.51.100.9"
    assert limits.address(request("203.0.113.7"), 0) == "198.51.100.9"


@pytest.mark.parametrize("hops, header, expected", [
    (1, "203.0.113.7", "203.0.113.7"),
    (1, "6.6.6.6, 203.0.113.7", "203.0.113.7"),  # entries to the left are the client's own
    (2, "6.6.6.6, 203.0.113.7, 192.0.2.50", "203.0.113.7"),
])
def test_trusted_proxies_count_from_the_right(hops, header, expected):
    assert limits.address(request(header), hops) == expected


def test_every_forwarding_header_line_counts_not_just_the_first():
    # A client can send its own line, and a proxy may add its own as a second line instead of appending to the first.
    assert limits.address(request("6.6.6.6", "203.0.113.7"), 1) == "203.0.113.7"


@pytest.mark.parametrize("header", [None, "", "not-an-ip", "203.0.113.7, <script>"])
def test_an_unusable_forwarding_header_falls_back_to_the_peer(header):
    lines = () if header is None else (header,)
    assert limits.address(request(*lines), 1) == "198.51.100.9"


def test_fewer_entries_than_trusted_proxies_falls_back_to_the_peer():
    assert limits.address(request("203.0.113.7"), 2) == "198.51.100.9"


def test_a_peer_that_is_not_an_address_is_kept_and_no_peer_gives_one_shared_key():
    assert limits.address(request(peer="testclient")) == "testclient"
    assert limits.address(request(peer=None)) == "unknown"


@pytest.mark.parametrize("one, other, same", [
    ("2001:db8:1:2::1", "2001:db8:1:2:ffff::9", True),   # one subscriber holds a whole /64: it is one client
    ("2001:db8:1:2::1", "2001:db8:1:3::1", False),
    ("::ffff:203.0.113.7", "203.0.113.7", True),         # an IPv4 client seen through a dual-stack socket
    ("::ffff:203.0.113.7", "::ffff:203.0.113.8", False),
    ("203.0.113.7", "203.0.113.8", False),
])
def test_an_ipv6_address_counts_as_its_64_and_a_mapped_ipv4_address_as_the_ipv4_address(one, other, same):
    assert (limits.address(request(peer=one)) == limits.address(request(peer=other))) is same
    assert (limits.address(request(one), 1) == limits.address(request(other), 1)) is same  # the same through a proxy's header


# ---- the settings

def test_the_settings_have_defaults_and_a_blank_one_counts_as_unset():
    assert (PerAddress.from_environ({}).per_min, PerAddress.from_environ({}).hops) == (8, 0)
    blank = PerAddress.from_environ({"MODEL_PER_IP_PER_MIN": "  ", "MODEL_TRUSTED_PROXY_HOPS": ""})
    assert (blank.per_min, blank.hops) == (8, 0)


def test_the_settings_are_read_from_the_environment():
    cap = PerAddress.from_environ({"MODEL_PER_IP_PER_MIN": " 5 ", "MODEL_TRUSTED_PROXY_HOPS": "2"})
    assert (cap.per_min, cap.hops) == (5, 2)


@pytest.mark.parametrize("name, value", [
    ("MODEL_PER_IP_PER_MIN", "0"), ("MODEL_PER_IP_PER_MIN", "1001"), ("MODEL_PER_IP_PER_MIN", "many"),
    ("MODEL_PER_IP_PER_MIN", "8.5"), ("MODEL_PER_IP_PER_MIN", "-3"), ("MODEL_PER_IP_PER_MIN", chr(0x663)),  # an Arabic-Indic three
    ("MODEL_TRUSTED_PROXY_HOPS", "6"), ("MODEL_TRUSTED_PROXY_HOPS", "-1"), ("MODEL_TRUSTED_PROXY_HOPS", "one"),
])
def test_a_setting_that_cannot_be_used_stops_the_app_from_being_built(name, value):
    with pytest.raises(ConfigError) as e:
        create_app(environ={name: value})
    assert name in str(e.value)


def test_a_bad_setting_is_named_and_its_value_is_not():
    with pytest.raises(ConfigError) as e:
        create_app(environ={"MODEL_PER_IP_PER_MIN": FAKE})
    assert "MODEL_PER_IP_PER_MIN" in str(e.value) and FAKE not in str(e.value)


# ---- the endpoints

def app_with(environ=None, **kw):
    intake, ask = Recorder(EMPTY), Recorder(NO_PASSAGE)
    kw = {"client": intake, "qa_client": ask, **kw}
    return TestClient(create_app(environ=environ or {}, **kw)), kw["client"], kw["qa_client"]


def intake_from(c, **headers):
    return c.post("/api/intake", content=json.dumps({"text": "My father passed away."}), headers={**JSON, **headers})


def ask_from(c, **headers):
    return c.post("/api/ask", content=json.dumps({"question": "Can a nominee claim?"}), headers={**JSON, **headers})


def decode_from(c, **headers):
    return c.post("/api/decode", content=json.dumps({"letter": "Kindly send a cancelled cheque.", "bank": "sbi"}), headers={**JSON, **headers})


def test_a_request_over_the_allowance_is_turned_away_before_the_model_is_called():
    c, intake, ask = app_with({"MODEL_PER_IP_PER_MIN": "2"})
    assert [ask_from(c).status_code, ask_from(c).status_code] == [200, 200]
    r = ask_from(c)
    assert (r.status_code, r.json()) == (429, {"error": "rate_limited", "message": errors.MESSAGES["rate_limited"]})
    assert re.fullmatch(r"[1-9][0-9]?", r.headers["retry-after"]) and int(r.headers["retry-after"]) <= 60
    assert len(ask.calls) == 2


@pytest.mark.parametrize("environ, limit", [({"MODEL_PER_IP_PER_MIN": "1"}, "minute"), ({"MODEL_PER_IP_PER_DAY": "1"}, "day"), ({"MODEL_PER_DAY": "1"}, "all")])
def test_a_turn_away_leaves_a_log_line_that_names_the_limit_and_nothing_the_person_sent(caplog, environ, limit):
    c, _, _ = app_with(environ)  # so that whoever watches the logs can see abuse, or the site's day running out, without the log holding anyone's details
    ask_from(c)
    with caplog.at_level(logging.WARNING, logger="app"):
        r = ask_from(c, **{"x-forwarded-for": "203.0.113.9"})
    assert r.status_code == 429
    assert [(rec.levelname, rec.getMessage()) for rec in caplog.records if rec.name == "app"] == [("WARNING", f"turned away: {limit}")]


def test_reading_text_and_asking_questions_share_one_allowance():
    c, intake, ask = app_with({"MODEL_PER_IP_PER_MIN": "2"})
    assert (intake_from(c).status_code, ask_from(c).status_code) == (200, 200)
    r = intake_from(c)
    assert (r.status_code, r.json()["error"], "retry-after" in r.headers) == (429, "rate_limited", True)
    assert ask_from(c).status_code == 429
    assert (len(intake.calls), len(ask.calls)) == (1, 1)


def test_reading_a_letter_shares_that_one_allowance_too():
    decode = Recorder(NO_REQUESTS)
    c, intake, ask = app_with({"MODEL_PER_IP_PER_MIN": "3"}, decode_client=decode)
    assert (intake_from(c).status_code, ask_from(c).status_code, decode_from(c).status_code) == (200, 200, 200)
    r = decode_from(c)
    assert (r.status_code, r.json()["error"], "retry-after" in r.headers) == (429, "rate_limited", True)
    assert (intake_from(c).status_code, ask_from(c).status_code) == (429, 429)
    assert (len(intake.calls), len(ask.calls), len(decode.calls)) == (1, 1, 1)


def test_two_addresses_behind_a_trusted_proxy_have_one_allowance_each():
    c, _, ask = app_with({"MODEL_PER_IP_PER_MIN": "1", "MODEL_TRUSTED_PROXY_HOPS": "1"})
    one, two = {"x-forwarded-for": "203.0.113.1"}, {"x-forwarded-for": "203.0.113.2"}
    assert [ask_from(c, **one).status_code, ask_from(c, **two).status_code] == [200, 200]
    assert [ask_from(c, **one).status_code, ask_from(c, **two).status_code] == [429, 429]
    assert len(ask.calls) == 2


def test_a_forwarding_header_does_not_buy_a_new_allowance_unless_proxies_are_trusted():
    c, _, ask = app_with({"MODEL_PER_IP_PER_MIN": "1"})
    assert ask_from(c, **{"x-forwarded-for": "203.0.113.1"}).status_code == 200
    assert ask_from(c, **{"x-forwarded-for": "203.0.113.2"}).status_code == 429
    assert len(ask.calls) == 1


@pytest.mark.parametrize("off", [{"client": None, "qa_client": None}, {"ai_ok": lambda: False}], ids=["no model", "switched off"])
def test_a_turn_away_because_the_model_is_off_does_not_use_up_the_allowance(off):
    c, _, _ = app_with({"MODEL_PER_IP_PER_MIN": "1"}, **off)
    assert [ask_from(c).status_code for _ in range(3)] == [503] * 3
    assert [intake_from(c).status_code for _ in range(3)] == [503] * 3


@pytest.mark.parametrize("off", [{"decode_client": None}, {"ai_ok": lambda: False}], ids=["no model", "switched off"])
def test_a_letter_turned_away_because_the_model_is_off_does_not_use_up_the_allowance(off):
    c, _, _ = app_with({"MODEL_PER_IP_PER_MIN": "1"}, **{"decode_client": Recorder(NO_REQUESTS), **off})
    assert [decode_from(c).status_code for _ in range(3)] == [503] * 3


def test_a_letter_request_the_app_cannot_read_does_not_use_up_the_allowance():
    c, _, _ = app_with({"MODEL_PER_IP_PER_MIN": "1"}, decode_client=Recorder(NO_REQUESTS))
    assert [c.post("/api/decode", content="{}", headers=JSON).status_code for _ in range(3)] == [422] * 3
    assert decode_from(c).status_code == 200


def test_a_request_the_app_cannot_read_does_not_use_up_the_allowance():
    c, _, ask = app_with({"MODEL_PER_IP_PER_MIN": "1"})
    assert [c.post("/api/ask", content="{}", headers=JSON).status_code for _ in range(3)] == [422] * 3
    assert ask_from(c).status_code == 200


def test_the_endpoints_that_need_no_model_are_never_limited():
    c, _, _ = app_with({"MODEL_PER_IP_PER_MIN": "1"})
    assert {c.get("/api/features").status_code for _ in range(5)} == {200}
    assert {c.get("/api/doc-info").status_code for _ in range(5)} == {200}


# ---- the day's allowances: the public key allows a fixed number of calls a month, and one address, or one bad day, must not use them all

DAY = 86400
GO = (0, None)


def test_an_address_has_a_day_allowance_as_well_as_a_minute_one():
    clock = Clock()
    cap = Allowance(per_min=10, per_day=2, all_day=100, clock=clock)
    assert [cap.wait(request()), cap.wait(request())] == [GO, GO]
    clock.now += 120  # the minute allowance is not what stops it now
    assert cap.wait(request()) == (DAY - 120, "day")
    clock.now += DAY - 120
    assert cap.wait(request()) == GO  # the first two have left the day


def test_a_quick_repeat_meets_the_minute_allowance_first():
    cap = Allowance(per_min=1, per_day=10, all_day=100, clock=Clock())
    assert cap.wait(request()) == GO
    assert cap.wait(request()) == (60, "minute")


def test_the_whole_site_has_one_day_allowance_that_every_address_shares():
    cap = Allowance(per_min=10, per_day=10, all_day=2, clock=Clock())
    assert [cap.wait(request(peer=f"198.51.100.{n}")) for n in (1, 2)] == [GO, GO]
    assert cap.wait(request(peer="198.51.100.3")) == (DAY, "all")


def test_when_more_than_one_allowance_is_used_up_the_longest_wait_is_the_one_reported():
    cap = Allowance(per_min=1, per_day=1, all_day=100, clock=Clock())
    cap.wait(request())
    assert cap.wait(request()) == (DAY, "day")  # the minute's 60 seconds are no use to someone who has to wait for tomorrow


def test_a_request_one_allowance_turns_away_does_not_use_up_the_others():
    clock = Clock()
    cap = Allowance(per_min=1, per_day=2, all_day=100, clock=clock)
    assert cap.wait(request()) == GO
    assert cap.wait(request())[1] == "minute"  # turned away: it must not count against the day
    clock.now += 61
    assert cap.wait(request()) == GO           # the day's second request
    clock.now += 61
    assert cap.wait(request())[1] == "day"


def test_an_address_the_whole_sites_allowance_turns_away_keeps_its_own_day():
    clock = Clock()
    cap = Allowance(per_min=10, per_day=1, all_day=1, clock=clock)
    assert cap.wait(request(peer="198.51.100.1")) == GO
    clock.now += DAY // 2
    assert cap.wait(request(peer="198.51.100.2"))[1] == "all"  # turned away: it must not count against .2's own day
    clock.now += DAY // 2                                      # the site's day is over, and .2's would not be
    assert cap.wait(request(peer="198.51.100.2")) == GO


def test_the_day_allowances_hold_when_many_requests_arrive_at_the_same_moment():
    cap, results = Allowance(per_min=1000, per_day=1000, all_day=10, clock=lambda: 1000.0), []
    cap._caps["all"]._hits["everyone"] = Yielding()  # lets the other threads run between a check and a count

    def go():
        for _ in range(10):
            results.append(cap.wait(request()))

    threads = [threading.Thread(target=go) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(results) == 80 and results.count(GO) == 10


def test_the_day_settings_have_defaults_a_blank_one_counts_as_unset_and_the_rest_are_read():
    plain = Allowance.from_environ({})
    assert (plain.per_min, plain.per_day, plain.all_day, plain.hops) == (8, 30, 100, 0)
    blank = Allowance.from_environ({"MODEL_PER_IP_PER_DAY": "  ", "MODEL_PER_DAY": ""})
    assert (blank.per_day, blank.all_day) == (30, 100)
    cap = Allowance.from_environ({"MODEL_PER_IP_PER_MIN": " 5 ", "MODEL_PER_IP_PER_DAY": "12", "MODEL_PER_DAY": " 40 ", "MODEL_TRUSTED_PROXY_HOPS": "2"})
    assert (cap.per_min, cap.per_day, cap.all_day, cap.hops) == (5, 12, 40, 2)


@pytest.mark.parametrize("name, value", [
    ("MODEL_PER_IP_PER_DAY", "0"), ("MODEL_PER_IP_PER_DAY", "100001"), ("MODEL_PER_IP_PER_DAY", "many"), ("MODEL_PER_IP_PER_DAY", "8.5"),
    ("MODEL_PER_IP_PER_DAY", "-3"), ("MODEL_PER_IP_PER_DAY", chr(0x663)),
    ("MODEL_PER_DAY", "0"), ("MODEL_PER_DAY", "1000001"), ("MODEL_PER_DAY", "lots"), ("MODEL_PER_DAY", "-1"), ("MODEL_PER_DAY", chr(0x663)),
])
def test_a_day_setting_that_cannot_be_used_stops_the_app_from_being_built(name, value):
    with pytest.raises(ConfigError) as e:
        create_app(environ={name: value})
    assert name in str(e.value)


@pytest.mark.parametrize("name", ["MODEL_PER_IP_PER_DAY", "MODEL_PER_DAY"])
def test_a_bad_day_setting_is_named_and_its_value_is_not(name):
    with pytest.raises(ConfigError) as e:
        create_app(environ={name: FAKE})
    assert name in str(e.value) and FAKE not in str(e.value)


def test_a_request_over_an_addresses_day_is_turned_away_before_the_model_is_called_and_told_to_come_back_tomorrow():
    c, _, ask = app_with({"MODEL_PER_IP_PER_MIN": "100", "MODEL_PER_IP_PER_DAY": "2"})
    assert [ask_from(c).status_code, ask_from(c).status_code] == [200, 200]
    r = ask_from(c)
    assert (r.status_code, r.json()) == (429, {"error": "daily_limit", "message": errors.MESSAGES["daily_limit"]})
    assert 3600 < int(r.headers["retry-after"]) <= DAY
    assert len(ask.calls) == 2


def test_reading_text_and_asking_questions_share_the_day_too():
    c, intake, ask = app_with({"MODEL_PER_IP_PER_MIN": "100", "MODEL_PER_IP_PER_DAY": "2"})
    assert (intake_from(c).status_code, ask_from(c).status_code) == (200, 200)
    assert (intake_from(c).json()["error"], ask_from(c).json()["error"]) == ("daily_limit", "daily_limit")
    assert (len(intake.calls), len(ask.calls)) == (1, 1)


def test_reading_a_letter_shares_the_day_too():
    decode = Recorder(NO_REQUESTS)
    c, intake, ask = app_with({"MODEL_PER_IP_PER_MIN": "100", "MODEL_PER_IP_PER_DAY": "2"}, decode_client=decode)
    assert (intake_from(c).status_code, decode_from(c).status_code) == (200, 200)
    assert (ask_from(c).json()["error"], decode_from(c).json()["error"]) == ("daily_limit", "daily_limit")
    assert (len(intake.calls), len(ask.calls), len(decode.calls)) == (1, 0, 1)


def test_a_letter_counts_against_the_whole_sites_day_as_a_question_does():
    decode = Recorder(NO_REQUESTS)
    c, _, ask = app_with({"MODEL_PER_IP_PER_MIN": "100", "MODEL_PER_IP_PER_DAY": "100", "MODEL_PER_DAY": "2", "MODEL_TRUSTED_PROXY_HOPS": "1"},
                         decode_client=decode)
    one, two, three = ({"x-forwarded-for": f"203.0.113.{n}"} for n in (1, 2, 3))
    assert [decode_from(c, **one).status_code, ask_from(c, **two).status_code] == [200, 200]
    r = decode_from(c, **three)
    assert (r.status_code, r.json()["error"]) == (429, "daily_limit")
    assert (len(decode.calls), len(ask.calls)) == (1, 1)


def test_the_whole_sites_day_is_shared_by_every_address_and_each_is_told_so():
    c, _, ask = app_with({"MODEL_PER_IP_PER_MIN": "100", "MODEL_PER_IP_PER_DAY": "100", "MODEL_PER_DAY": "2", "MODEL_TRUSTED_PROXY_HOPS": "1"})
    one, two, three = ({"x-forwarded-for": f"203.0.113.{n}"} for n in (1, 2, 3))
    assert [ask_from(c, **one).status_code, ask_from(c, **two).status_code] == [200, 200]
    r = ask_from(c, **three)
    assert (r.status_code, r.json()["error"]) == (429, "daily_limit")
    assert len(ask.calls) == 2


# ---- the extras: voice has day caps of its own (its per-minute caps are the extra's), and the extras count addresses as the core does

def test_an_allowance_with_no_minute_cap_has_only_the_day_ones():
    clock = Clock()
    cap = Allowance(None, per_day=3, all_day=100, clock=clock)
    assert [cap.wait(request()) for _ in range(3)] == [GO] * 3  # a burst is fine: the minute is not this cap's to limit
    assert cap.wait(request()) == (DAY, "day")


def test_the_voice_day_settings_have_defaults_a_blank_one_counts_as_unset_and_the_rest_are_read():
    plain = Allowance.for_voice({})
    assert (plain.per_min, plain.per_day, plain.all_day, plain.hops) == (None, 10, 100, 0)
    blank = Allowance.for_voice({"VOICE_PER_IP_PER_DAY": "  ", "VOICE_PER_DAY": "", "VOICE_TRUSTED_PROXY_HOPS": " "})
    assert (blank.per_day, blank.all_day, blank.hops) == (10, 100, 0)
    cap = Allowance.for_voice({"VOICE_PER_IP_PER_DAY": " 4 ", "VOICE_PER_DAY": "40", "VOICE_TRUSTED_PROXY_HOPS": "2"})
    assert (cap.per_day, cap.all_day, cap.hops) == (4, 40, 2)


@pytest.mark.parametrize("name, value", [
    ("VOICE_PER_IP_PER_DAY", "0"), ("VOICE_PER_IP_PER_DAY", "100001"), ("VOICE_PER_IP_PER_DAY", "ten"), ("VOICE_PER_IP_PER_DAY", chr(0x663)),
    ("VOICE_PER_DAY", "0"), ("VOICE_PER_DAY", "1000000"), ("VOICE_PER_DAY", "-1"), ("VOICE_PER_DAY", "8.5"),
])
def test_a_voice_day_setting_that_cannot_be_used_stops_the_app_from_being_built_and_is_named_not_shown(name, value):
    with pytest.raises(ConfigError) as e:
        Allowance.for_voice({name: value})
    assert name in str(e.value)
    with pytest.raises(ConfigError) as e:
        create_app(environ={name: FAKE})  # the app reads them whether or not voice is switched on, as it does the model's
    assert name in str(e.value) and FAKE not in str(e.value)


def test_the_extras_inherit_the_cores_proxy_count_unless_they_have_one_of_their_own():
    inherited = limits.with_hops({"MODEL_TRUSTED_PROXY_HOPS": "1"})
    assert (inherited["VOICE_TRUSTED_PROXY_HOPS"], inherited["COPILOT_TRUSTED_PROXY_HOPS"]) == ("1", "1")
    own = limits.with_hops({"MODEL_TRUSTED_PROXY_HOPS": "1", "VOICE_TRUSTED_PROXY_HOPS": "0", "COPILOT_TRUSTED_PROXY_HOPS": " 2 "})
    assert (own["VOICE_TRUSTED_PROXY_HOPS"], own["COPILOT_TRUSTED_PROXY_HOPS"]) == ("0", " 2 ")  # their own, "0" too
    assert limits.with_hops({"MODEL_TRUSTED_PROXY_HOPS": "1", "VOICE_TRUSTED_PROXY_HOPS": "  "})["VOICE_TRUSTED_PROXY_HOPS"] == "1"  # blank is unset


@pytest.mark.parametrize("environ", [{}, {"MODEL_TRUSTED_PROXY_HOPS": ""}, {"MODEL_TRUSTED_PROXY_HOPS": "  "}, {"A": "b"}])
def test_with_nothing_to_hand_on_the_settings_come_back_as_they_were(environ):
    assert limits.with_hops(environ) == environ


def test_the_settings_handed_in_are_not_changed():
    environ = {"MODEL_TRUSTED_PROXY_HOPS": "1"}
    limits.with_hops(environ)
    assert environ == {"MODEL_TRUSTED_PROXY_HOPS": "1"}
