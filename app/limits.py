"""Caps on how often the model may be called. /api/intake and /api/ask spend model calls and share them: the public key allows 30 calls
a minute and a fixed number a month for everybody, so one address must not be able to use them all, and neither may one bad day. ASCII only."""
import ipaddress
import math
import re
import threading
import time
from collections import deque

PER_MIN, PER_DAY, ALL_DAY, HOPS = "MODEL_PER_IP_PER_MIN", "MODEL_PER_IP_PER_DAY", "MODEL_PER_DAY", "MODEL_TRUSTED_PROXY_HOPS"
VOICE_PER_DAY, VOICE_ALL_DAY, VOICE_HOPS = "VOICE_PER_IP_PER_DAY", "VOICE_PER_DAY", "VOICE_TRUSTED_PROXY_HOPS"
EXTRA_HOPS = (VOICE_HOPS, "COPILOT_TRUSTED_PROXY_HOPS")  # the extras read their own proxy count
DAY = 86400.0


class ConfigError(Exception):
    """The message names the setting and never its value."""


def _whole(environ, name, default, low, high):
    raw = (environ.get(name) or "").strip()
    if not raw:
        return default
    if not re.fullmatch(r"[0-9]{1,6}", raw) or not low <= int(raw) <= high:  # [0-9], not \d: no other scripts' digits
        raise ConfigError(f"{name} must be a whole number from {low} to {high}")
    return int(raw)


def _bucket(text):
    """What a request is counted under. An IPv6 address counts as its /64 (one subscriber holds a whole /64, so every address in
    it is one client); an IPv4 address mapped into IPv6 counts as that IPv4 address; anything else is kept as it is."""
    if text is None:
        return "unknown"
    try:
        ip = ipaddress.ip_address(text)
    except ValueError:
        return text
    if ip.version == 6 and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return str(ip) if ip.version == 4 else f"{int(ip) >> 64:016x}/64"


def address(request, hops=0):
    """The address a request is counted under. X-Forwarded-For is the client's to write, so it is read only for the stated number
    of trusted proxies, counted from the right (each proxy adds the address it saw). Every header line is joined first: a
    client's own line must not hide the one a proxy added after it. Anything unusable falls back to the peer."""
    if hops:
        parts = [p.strip() for p in ",".join(request.headers.getlist("x-forwarded-for")).split(",")]
        if len(parts) >= hops:
            try:
                return _bucket(str(ipaddress.ip_address(parts[-hops])))
            except ValueError:
                pass
    return _bucket(request.client.host if request.client else None)


def with_hops(environ):
    """A copy of `environ` in which the extras count addresses as the core does: an extra with no proxy count of its own (unset or
    blank; "0" is its own) gets MODEL_TRUSTED_PROXY_HOPS. Left apart, each would count every visitor as the proxy's one address."""
    hops = (environ.get(HOPS) or "").strip()
    return {**environ, **{name: hops for name in EXTRA_HOPS if hops and not (environ.get(name) or "").strip()}}


class PerAddress:
    """At most `per_min` counted requests per address in any `window` seconds (`per_min` is the number, whatever the window). With
    `everyone` the requests of all addresses are counted together instead. wait(request) returns 0 when the request may go on
    (and counts it), otherwise the whole seconds to wait, never less than 1. Safe to call from the endpoints' worker threads."""

    # ponytail: in memory, so one process only; a shared store if the app ever runs as more than one.
    def __init__(self, per_min=8, hops=0, *, window=60.0, clock=time.monotonic, max_keys=10_000, lock=None, everyone=False):
        if type(per_min) is not int or per_min < 1:
            raise ValueError("per_min must be a whole number of at least 1")
        self.per_min, self.hops, self.window, self.max_keys, self.everyone = per_min, hops, window, max_keys, everyone
        self._clock, self._hits, self._lock = clock, {}, lock or threading.Lock()

    @classmethod
    def from_environ(cls, environ):
        return cls(_whole(environ, PER_MIN, 8, 1, 1000), _whole(environ, HOPS, 0, 0, 5))

    def wait(self, request):
        with self._lock:
            return self._admit(self._key(request), self._clock(), take=True)

    def _key(self, request):
        return "everyone" if self.everyone else address(request, self.hops)

    def _admit(self, key, now, take):
        """With the lock held: 0 if `key` may go on at `now`, otherwise the wait. Only `take` counts the request."""
        hits = self._hits.get(key)
        if hits is None:
            if len(self._hits) >= self.max_keys:
                self._purge(now)
                if len(self._hits) >= self.max_keys:
                    return math.ceil(self.window)  # fails closed: too many distinct addresses in the window
            if not take:
                return 0  # nothing counted for it yet, and an allowance is at least 1
            hits = self._hits[key] = deque()
        while hits and now - hits[0] >= self.window:
            hits.popleft()
        if len(hits) >= self.per_min:
            return max(1, math.ceil(self.window - (now - hits[0])))  # never 0: the caller reads 0 as "go on"; this form cannot exceed the window, which `hits[0] + window - now` can by a rounding error
        if take:
            hits.append(now)
        return 0

    def _purge(self, now):
        for key in [k for k, hits in self._hits.items() if not hits or now - hits[-1] >= self.window]:
            del self._hits[key]


class Allowance:
    """The caps on calls to the model, together: each address's minute and each address's day, and one day for the whole site. They are
    checked and counted under one lock, so a request is counted by all of them or by none (one that any cap turns away uses up nothing
    of the others), and a crowd arriving at once cannot get past a cap between its check and its count. wait(request) returns
    (0, None) to go on, otherwise (whole seconds to wait, which cap: "minute", "day" or "all"), the one with the longest wait.
    `per_min` None leaves the minute cap out."""

    # ponytail: in memory, so a restart starts the days again; the gateway's own monthly count is the hard stop.
    def __init__(self, per_min=8, per_day=30, all_day=100, hops=0, *, clock=time.monotonic):
        lock = threading.Lock()
        self.per_min, self.per_day, self.all_day, self.hops, self._lock, self._clock = per_min, per_day, all_day, hops, lock, clock
        self._caps = {"day": PerAddress(per_day, hops, window=DAY, clock=clock, lock=lock),
                      "all": PerAddress(all_day, hops, window=DAY, clock=clock, lock=lock, everyone=True)}
        if per_min is not None:  # None: the route has minute caps of its own (voice)
            self._caps["minute"] = PerAddress(per_min, hops, clock=clock, lock=lock)

    @classmethod
    def from_environ(cls, environ):
        return cls(_whole(environ, PER_MIN, 8, 1, 1000), _whole(environ, PER_DAY, 30, 1, 100_000), _whole(environ, ALL_DAY, 100, 1, 999_999),
                   _whole(environ, HOPS, 0, 0, 5))

    @classmethod
    def for_voice(cls, environ):
        """The day caps on voice, which spends money: the speech service's balance is the real stop, and the spend ledger starts again
        whenever a free host's disk does. The extra's own minute caps are its own."""
        return cls(None, _whole(environ, VOICE_PER_DAY, 10, 1, 100_000), _whole(environ, VOICE_ALL_DAY, 100, 1, 999_999), _whole(environ, VOICE_HOPS, 0, 0, 5))

    def wait(self, request):
        with self._lock:
            now = self._clock()
            keys = {name: cap._key(request) for name, cap in self._caps.items()}
            slowest = max((cap._admit(keys[name], now, take=False), name) for name, cap in self._caps.items())
            if slowest[0]:
                return slowest
            for name, cap in self._caps.items():
                cap._admit(keys[name], now, take=True)
            return 0, None
