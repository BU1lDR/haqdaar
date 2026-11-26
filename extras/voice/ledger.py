"""Spend ledger: integer micro-dollars, worst case booked before each call, never refunded, unreadable means refuse."""
import contextlib
import json
import math
import os
import threading
from pathlib import Path

PRICE_MICRO_PER_SECOND = 50  # $0.18 per hour of audio. UNVERIFIED: not read from the provider's current price list.
MIN_SECONDS = 10  # worst case: at least this much is billed per call


def worst_case_micro(seconds):
    return PRICE_MICRO_PER_SECOND * max(MIN_SECONDS, math.ceil(seconds))


class Refused(Exception):
    """Booking denied. The message is only the reason, never a path."""

    def __init__(self, reason):
        super().__init__(reason)
        self.reason = reason  # "off" | "limit" | "unreadable" | "unwritable"


class Ledger:
    # ponytail: the lock is per process, so run one worker; add a cross-process lock if that ever changes.
    def __init__(self, path, limit_micro):
        self.path = Path(path)
        self.limit = limit_micro
        self._lock = threading.Lock()
        self._off = False  # in-memory copy of the off switch: a failed file write must not turn voice back on

    def _read(self):
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return {"v": 1, "spent_micro": 0, "off": False}  # first run (a missing directory fails later, at the write)
        except (OSError, ValueError):
            raise Refused("unreadable") from None
        valid = (
            isinstance(data, dict) and set(data) == {"v", "spent_micro", "off"}
            and type(data["v"]) is int and data["v"] == 1
            and type(data["spent_micro"]) is int and data["spent_micro"] >= 0
            and type(data["off"]) is bool
        )
        if not valid:
            raise Refused("unreadable")
        return data

    def _write(self, state):
        tmp = self.path.with_name(self.path.name + ".tmp")
        try:
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(state, f)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, self.path)
        except OSError:
            with contextlib.suppress(OSError):
                tmp.unlink(missing_ok=True)
            raise Refused("unwritable") from None

    def _check(self, micro):
        if self._off:
            raise Refused("off")
        state = self._read()
        if state["off"]:
            raise Refused("off")
        if state["spent_micro"] + micro > self.limit:
            raise Refused("limit")
        return state

    def book(self, micro):
        """Reserve the worst-case cost before the paid call. There is no refund, whatever the call does."""
        if type(micro) is not int or micro <= 0:
            raise ValueError("booking must be a positive whole number of micro-dollars")
        with self._lock:
            state = self._check(micro)
            state["spent_micro"] += micro
            self._write(state)

    def can_book(self, micro):
        with self._lock:
            try:
                self._check(micro)
            except Refused:
                return False
            return True

    def switch_off(self):
        with self._lock:
            self._off = True
            with contextlib.suppress(Refused):  # a corrupt or unwritable file already refuses every booking
                state = self._read()
                state["off"] = True
                self._write(state)
