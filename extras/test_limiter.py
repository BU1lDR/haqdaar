from types import SimpleNamespace

import pytest
from starlette.datastructures import Headers

from extras.limiter import RateLimiter, client_key


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


def test_allows_the_limit_then_says_how_long_to_wait():
    clock = Clock()
    limiter = RateLimiter(2, clock=clock)
    assert [limiter.hit("a"), limiter.hit("a")] == [0, 0]
    clock.now += 10
    assert limiter.hit("a") == 50  # the oldest hit leaves the window 50 s from now


def test_window_slides_and_refused_hits_are_not_recorded():
    clock = Clock()
    limiter = RateLimiter(1, clock=clock)
    assert limiter.hit("a") == 0
    clock.now += 30
    assert limiter.hit("a") == 30  # refused; must not push the window forward
    clock.now += 30
    assert limiter.hit("a") == 0   # 60 s after the only recorded hit


def test_keys_are_independent():
    limiter = RateLimiter(1, clock=Clock())
    assert limiter.hit("a") == 0
    assert limiter.hit("b") == 0
    assert limiter.hit("a") > 0


def test_retry_after_is_a_whole_number_of_seconds_of_at_least_one():
    clock = Clock()
    limiter = RateLimiter(1, clock=clock)
    limiter.hit("a")
    clock.now += 59.9
    wait = limiter.hit("a")
    assert type(wait) is int and wait == 1


def test_a_refusal_is_never_reported_as_zero_even_when_float_rounding_loses_the_remaining_time():
    # At 1e16 a float cannot hold "+ 1", so hit time + window - now computes to 0.0 while the window is still open.
    # 0 means "allowed" to the caller, so a refused hit must still report at least one second.
    limiter = RateLimiter(1, window=1.0, clock=lambda: 1e16)
    assert limiter.hit("a") == 0
    assert limiter.hit("a") >= 1


@pytest.mark.parametrize("window, now", [(60.0, 1000.003), (86400.0, 54862.031)])
def test_the_wait_is_never_longer_than_the_window_even_when_float_rounding_adds_to_it(window, now):
    # The clock ticks every 15.6 ms on Windows, so a second hit can see the very time of the first. For these clock values
    # (a machine's uptime in seconds) hit time + window - now then computes to a hair over the window, and rounding up made it one second more.
    limiter = RateLimiter(1, window=window, clock=lambda: now)
    assert limiter.hit("a") == 0
    assert limiter.hit("a") == int(window)


@pytest.mark.parametrize("limit", [0, -1, 1.5, True, None, "5"])
def test_a_limit_that_is_not_a_whole_number_of_at_least_one_is_refused_at_construction(limit):
    with pytest.raises(ValueError):
        RateLimiter(limit)


def test_too_many_distinct_keys_fails_closed_and_recovers_when_the_window_passes():
    clock = Clock()
    limiter = RateLimiter(5, clock=clock, max_keys=3)
    assert [limiter.hit(k) for k in "abc"] == [0, 0, 0]
    assert limiter.hit("d") > 0       # table full of live keys: refuse the newcomer
    assert limiter.hit("a") == 0      # a known key is unaffected
    clock.now += 61
    assert limiter.hit("d") == 0      # expired keys are purged to make room


def request(*forwarded, peer="198.51.100.9"):
    """A request stub whose headers are Starlette's real Headers; each argument is one X-Forwarded-For line."""
    headers = Headers(raw=[(b"x-forwarded-for", line.encode()) for line in forwarded])
    return SimpleNamespace(client=SimpleNamespace(host=peer) if peer else None, headers=headers)


def test_forwarding_header_is_ignored_unless_proxies_are_trusted():
    assert client_key(request("203.0.113.7")) == "198.51.100.9"
    assert client_key(request("203.0.113.7"), trusted_hops=0) == "198.51.100.9"


@pytest.mark.parametrize(
    "hops,header,expected",
    [
        (1, "203.0.113.7", "203.0.113.7"),
        (1, "6.6.6.6, 203.0.113.7", "203.0.113.7"),         # entries to the left are client-supplied
        (2, "6.6.6.6, 203.0.113.7, 192.0.2.50", "203.0.113.7"),
        (1, "2001:db8::1", "2001:db8::1"),
    ],
)
def test_trusted_proxies_count_from_the_right(hops, header, expected):
    assert client_key(request(header), trusted_hops=hops) == expected


def test_every_forwarding_header_line_counts_not_just_the_first():
    # A client can send its own line, and a proxy may add its own as a second line instead of appending to the first.
    assert client_key(request("6.6.6.6", "203.0.113.7"), trusted_hops=1) == "203.0.113.7"


@pytest.mark.parametrize("header", [None, "", "not-an-ip", "203.0.113.7, <script>"])
def test_unusable_forwarding_header_falls_back_to_the_peer(header):
    lines = () if header is None else (header,)
    assert client_key(request(*lines), trusted_hops=1) == "198.51.100.9"


def test_fewer_entries_than_trusted_hops_falls_back_to_the_peer():
    assert client_key(request("203.0.113.7"), trusted_hops=2) == "198.51.100.9"


def test_no_peer_address_gives_one_shared_key():
    assert client_key(request(peer=None)) == "unknown"
