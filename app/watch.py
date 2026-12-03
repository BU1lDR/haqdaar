"""The page watch: what Olostep's change monitors say about the pages each bank's claim papers are listed on. Standard library
only. ASCII only.

Four monitors (made by hand on 1 Dec 2026: one per listing page, two for HDFC) look at their page once a day and record an
event each time; `changed` says whether the page differs from the check before. This module only READS those events (a read
costs no credits) and boils them down to one claim per bank, which the plan page shows as one line:

  ok       every monitor of the bank has a check no older than STALE and none has ever seen a change
  changed  some monitor has seen a change, however long ago (the corpus is not edited by this: a person reads the page first)
  (none)   a monitor has not been read yet, has no usable row, or has not run for days: the page says nothing rather than guess

Only a state and dates leave this module, never an event's free-text summary (it is not ours to trust), its snapshot address,
a monitor id or the key. A failed read is logged by bank and kind only. The watch is off when OLOSTEP_API_KEY is not set.
"""
import http.client
import json
import logging
import re
import ssl
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from typing import NamedTuple

log = logging.getLogger("app.watch")

TTL = 3600         # a reading is kept this long: the monitors run once a day, so an hour's lag does not show
RETRY = 300        # ... and five minutes after a refresh in which a read failed
STALE = 4 * 86400  # an "ok" needs a check no older than this: a monitor that has stopped running claims nothing
TIMEOUT = 5.0      # seconds for one read; the reads of a refresh run side by side
MAX_REPLY = 1 << 19
CHUNK = 1 << 14
HOST = "api.olostep.com"
AGENT = "page-reader/1.0"  # a plain client name: the API answers 200 with or without one (checked live on 2 Dec 2026)
ID = re.compile(r"monitor_[a-z0-9]{6,32}")
_KEY = re.compile(r"[!-~]+")  # visible ASCII: no space, no control character, so the key cannot split a header
IST = timezone(timedelta(hours=5, minutes=30))
YEAR_2100 = 4_102_444_800  # a row's time is whole seconds before this, or it is not read (milliseconds, say)

# One monitor per listing page. An id reads nothing without the key; it is not a secret.
MONITORS = {
    "sbi": ["monitor_tlvpzntej8"],                         # SBI's listing page
    "hdfc": ["monitor_176dw7uwm4", "monitor_egsf3z28xv"],  # HDFC's forms page and its rates page
    "icici": ["monitor_jubdboy86u"],                       # ICICI's listing page
}


class WatchError(Exception):
    """A failed read: a kind (status, bad_reply, timeout, network) and the HTTP status when a reply came. Nothing else, so it can
    reach a log line without the key, the address, an id or the reply."""

    def __init__(self, kind, status=None):
        super().__init__(f"{kind} {status}" if status else kind)
        self.kind, self.status = kind, status


def call(key, method, path, body=None, *, host=HOST, port=443, tls=True, timeout=TIMEOUT, max_reply=MAX_REPLY):
    """One bounded request to Olostep, its reply decoded from JSON. The key goes as a bearer; a JSON `body` makes it a POST's
    payload; a redirect is not followed (it is an error); the reply is read up to `max_reply` bytes and within `timeout` seconds in
    all. Every failure is a WatchError (a kind and a status, nothing else), so it can reach a log line."""
    headers = {"Authorization": "Bearer " + key, "Accept": "application/json", "User-Agent": AGENT}
    payload = None if body is None else json.dumps(body).encode()
    if payload is not None:
        headers["Content-Type"] = "application/json"
    deadline, got, conn, resp = time.monotonic() + timeout, bytearray(), None, None
    try:
        conn = (http.client.HTTPSConnection(host, port, timeout=timeout, context=ssl.create_default_context()) if tls
                else http.client.HTTPConnection(host, port, timeout=timeout))
        conn.request(method, path, body=payload, headers=headers)
        resp = conn.getresponse()
        if resp.status != 200:
            raise WatchError("status", resp.status)
        while len(got) <= max_reply:
            chunk = resp.read(CHUNK)
            if not chunk:
                break
            got += chunk
            if time.monotonic() > deadline:
                raise TimeoutError
    except TimeoutError:  # first: it is an OSError too
        raise WatchError("timeout") from None
    except (OSError, http.client.HTTPException):
        raise WatchError("network") from None
    finally:
        if resp is not None:
            resp.close()
        if conn is not None:
            conn.close()
    if len(got) > max_reply:
        raise WatchError("bad_reply")
    try:
        return json.loads(bytes(got))
    except (ValueError, RecursionError):
        raise WatchError("bad_reply") from None


def olostep_fetch(key, *, host=HOST, port=443, tls=True, timeout=TIMEOUT):
    """The transport: fetch(monitor_id) is the decoded JSON of that monitor's newest 100 events, newest first (one GET)."""

    def fetch(monitor):
        if not ID.fullmatch(monitor):
            raise ValueError("not a monitor id")  # before any request: the id goes into the path
        return call(key, "GET", f"/v1/monitors/{monitor}/events?limit=100", host=host, port=port, tls=tls, timeout=timeout)

    return fetch


class Seen(NamedTuple):
    first: int          # the oldest event's time, in epoch seconds
    last: int           # the newest event's
    change: int | None  # the newest event that saw a change, if any


def _digest(got):
    """What one reply proves, or None when it proves nothing. A row is read only if its time is whole seconds and its `changed` is
    a real true or false; anything else about the reply is ignored."""
    rows = got.get("data") if isinstance(got, dict) else None
    times, changes = [], []
    for row in rows if isinstance(rows, list) else ():
        if not isinstance(row, dict):
            continue
        created, changed = row.get("created"), row.get("changed")
        if type(created) is not int or not 0 < created < YEAR_2100 or type(changed) is not bool:
            continue
        times.append(created)
        if changed:
            changes.append(created)
    return Seen(min(times), max(times), max(changes, default=None)) if times else None


def _day(seconds):
    return datetime.fromtimestamp(seconds, IST).date().isoformat()


class Watch:
    """`fetch(monitor_id)` returns a monitor's decoded events reply; `banks` maps a bank code to its monitor ids; `clock` gives
    the time in seconds. status() answers from the last reading and first reads again when that is due, in one thread at a time:
    an ask that comes while another is reading does not wait, and sees the last reading."""

    def __init__(self, fetch, banks, *, clock=time.time):
        if not banks or any(not ids or not all(ID.fullmatch(i) for i in ids) for ids in banks.values()):
            raise ValueError("every bank needs monitor ids that are plain monitor names")
        self.fetch, self.clock = fetch, clock
        self.banks = {bank: tuple(ids) for bank, ids in banks.items()}
        self._seen, self._next, self._lock = {}, 0, threading.Lock()

    def status(self):
        """{bank: {"state": "ok", "date", "since"} or {"state": "changed", "date"}}, dates as YYYY-MM-DD in India; a bank with
        no claim is left out."""
        if self.clock() >= self._next and self._lock.acquire(blocking=False):
            try:
                if self.clock() >= self._next:  # the ask before may have just finished a reading
                    self._refresh()
            finally:
                self._lock.release()
        return self._claims(self.clock())

    def _refresh(self):
        pairs = [(bank, monitor) for bank, ids in self.banks.items() for monitor in ids]
        with ThreadPoolExecutor(len(pairs)) as pool:
            digests = list(pool.map(lambda pair: self._read(*pair), pairs))
        seen = dict(self._seen)  # swapped in whole: an ask that is reading it never sees it change
        seen.update({monitor: d for (_, monitor), d in zip(pairs, digests) if d})  # a failed read keeps the last good one
        self._seen = seen
        self._next = self.clock() + (TTL if all(digests) else RETRY)

    def _read(self, bank, monitor):
        try:
            digest = _digest(self.fetch(monitor))
            if digest is None:
                raise WatchError("bad_reply")
            return digest
        except Exception as e:  # by bank and kind only: a message could carry the key or an id
            log.warning("page watch: a read for %s failed: %s", bank, e if isinstance(e, WatchError) else type(e).__name__)
            return None

    def _claims(self, now):
        seen, out = self._seen, {}
        for bank, ids in self.banks.items():
            reads = [seen.get(monitor) for monitor in ids]
            if changes := [r.change for r in reads if r and r.change]:
                out[bank] = {"state": "changed", "date": _day(max(changes))}  # however old: a change is not forgotten
            elif all(reads) and now - min(r.last for r in reads) <= STALE:
                out[bank] = {"state": "ok", "date": _day(min(r.last for r in reads)), "since": _day(max(r.first for r in reads))}
        return out


def load_banks():
    return {bank: list(ids) for bank, ids in MONITORS.items()}


def from_env(environ):
    """A Watch over the shipped monitors when OLOSTEP_API_KEY is set to a value that can go in a header, else None (the page then
    shows no line). Nothing is read until the first ask."""
    key = (environ.get("OLOSTEP_API_KEY") or "").strip()
    if not key:
        return None
    if not _KEY.fullmatch(key):
        log.warning("OLOSTEP_API_KEY holds a character a header cannot carry: the page watch stays off")
        return None
    return Watch(olostep_fetch(key), load_banks())
