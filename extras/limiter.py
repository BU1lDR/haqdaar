"""Per-minute caps and the address a cap is keyed on."""
import ipaddress
import math
import time
from collections import deque


class RateLimiter:
    """Sliding window. hit(key) returns 0 when allowed (and records the hit), else the seconds to wait."""

    # ponytail: in memory and not thread-safe: one worker, called from the event loop only; a shared store if that ever changes.
    def __init__(self, limit, window=60.0, clock=time.monotonic, max_keys=10_000):
        if type(limit) is not int or limit < 1:
            raise ValueError("limit must be a whole number of at least 1")
        self.limit, self.window, self._clock, self.max_keys = limit, window, clock, max_keys
        self._hits = {}

    def hit(self, key):
        now = self._clock()
        hits = self._hits.get(key)
        if hits is None:
            if len(self._hits) >= self.max_keys:
                self._purge(now)
                if len(self._hits) >= self.max_keys:
                    return math.ceil(self.window)  # fails closed: too many distinct clients in the window
            hits = self._hits[key] = deque()
        while hits and now - hits[0] >= self.window:
            hits.popleft()
        if len(hits) >= self.limit:
            return max(1, math.ceil(self.window - (now - hits[0])))  # never 0: the caller reads 0 as "allowed"; this form cannot exceed the window, which `hits[0] + window - now` can by a rounding error
        hits.append(now)
        return 0

    def _purge(self, now):
        for key in [k for k, hits in self._hits.items() if not hits or now - hits[-1] >= self.window]:
            del self._hits[key]


def client_key(request, trusted_hops=0):
    """The address a cap is keyed on. X-Forwarded-For is client-controlled, so it is read only for the
    stated number of trusted proxies, counted from the right (each proxy appends the address it saw).
    Every header line is joined first: a client's own line must not hide the one a proxy added after it."""
    if trusted_hops > 0:
        parts = [p.strip() for p in ",".join(request.headers.getlist("x-forwarded-for")).split(",")]
        if len(parts) >= trusted_hops:
            try:
                return str(ipaddress.ip_address(parts[-trusted_hops]))
            except ValueError:
                pass
    return request.client.host if request.client else "unknown"
