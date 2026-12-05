"""The daily read: Olostep reads each SBI and HDFC file again, and the plan page says which saved passages were found in it.
Standard library only. ASCII only.

When OLOSTEP_DAILY_READ is 1 and OLOSTEP_API_KEY is set, a thread asks Olostep once a day for the text of every source file on a
live host (SBI's and HDFC's, the hosts the drift tool downloads from) and looks for every saved passage in it by the drift tool's
rule for its second reader: the passage's words in order, with the same numbers. That reader's PDF conversion varies from call to
call, so a passage it does not find is looked for in up to two more readings. What is kept, in memory, is per source a time and
the ids of passages that were not found: never a word of a reply, never an address.

What a stamp claims, and no more: these saved sentences were found again, with the same numbers, in what Olostep read from the
bank's file on that day. It does not say the rest of the file is unchanged. A reply that is not today's (Olostep's cache), a
reply with none of the file's words in it (a block page) and a failed read are no verdict, and a reading older than STALE claims
nothing.

ICICI's files and RBI's page never go to Olostep (ICICI's robots file disallows its PDFs; RBI's host blocks scripts). Their
stamps come from corpus/checked-by-hand.json: a date and how it was looked at, written only when the author really looked.

Spending is bounded four ways: the switch (a key alone spends nothing), the floor (nothing is read when the account has fewer than
FLOOR credits), PER_RUN credits for a run and READINGS readings of a file. A restart forgets the readings and reads again after
FIRST_DELAY seconds, so the floor is all that bounds a loop of restarts.
"""
import json
import logging
import math
import re
import threading
import time
from collections import Counter
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

from app.watch import _KEY, HOST, WatchError, _day, call

log = logging.getLogger("app.readcheck")
ROOT = Path(__file__).resolve().parent.parent

LIVE_HOSTS = {"sbi.bank.in", "www.hdfc.bank.in"}  # the only hosts a file address may be sent to Olostep from
UNREADABLE = {"sbi.i-b.2", "hdfc.i-b.2"}          # tables the reader flattens: never judged by it (corpus/tools/crosscheck.py VISUAL)
READER_ARTEFACTS = {"sbi.i-e.1", "hdfc.policy.3.i.b"}  # unchanged passages that the reader reads wrongly (corpus/tools/drift.py)
STALE = 3 * 86400    # a reading older than this claims nothing
FLOOR = 1000         # credits the account must still hold for a run to start
PER_RUN = 40         # credits one run may spend (a file costs about 1)
READINGS = 3         # readings of one file at most
FIRST_DELAY = 90     # seconds from the start to the first run
EVERY = 86400
MAX_PAGE = 1 << 21   # a file's text can be far bigger than a monitor's events: 2 MiB
HOW = {"copy", "page"}
RANK = {"ok": 0, "numbers differ": 1, "not found": 2}


# ---- the reader: a copy of corpus/tools/drift.py's (the tool needs PyMuPDF, the app must not); a test holds the two together ------

MARK = re.compile(r"(?m)^[ \t>*#|-]*\(?[0-9A-Za-z]{1,4}[.)]\s+")  # a list or footnote number at the start of a line


def _tokens(text):
    return [(m.group().lower(), m.start(), m.end()) for m in re.finditer(r"[^\W\d_]+", text) if len(m.group()) > 2]


def _numbers(text):
    return Counter(re.findall(r"\d{2,}", MARK.sub(" ", text)))


def reader_of(md):
    """read(passage) -> ("ok", []) | ("numbers differ", [numbers the passage has and the file does not]) | ("not found", [])."""
    md = md.replace("\\", " ")
    toks = _tokens(md)
    joined = " " + " ".join(t[0] for t in toks) + " "

    def read(passage):
        words = [t[0] for t in _tokens(passage.replace("\\", " "))]
        pos = joined.find(" " + " ".join(words) + " ") if words else -1
        if pos < 0:
            return "not found", []
        k = joined.count(" ", 0, pos)  # index of the first matching word
        missing = _numbers(passage) - _numbers(md[toks[k][1]:toks[k + len(words) - 1][2]])
        return ("numbers differ", sorted(missing)) if missing else ("ok", [])

    return read


def _why(e):
    return str(e) if isinstance(e, WatchError) else type(e).__name__  # a kind, never a message: it could carry the key or an address


def read_passages(scrape, url, passages, *, readings=READINGS, budget=PER_RUN):
    """What became of each passage of one file. `scrape(url)` is {"markdown", "credits"}; `budget` is the credits this file may use.
    -> {"credits": spent, "bad": ids found in no reading with their numbers, "unread": ids that cannot be judged (a flattened table;
    a known misreading that was missed), "failed": None, or "first_read", "later_read", "nothing_found" or "budget" when there is no
    verdict for the file, "why": the kind of error (only with a failed read)}. A passage counts as found if any reading has it."""
    ask = [p for p in passages if p["id"] not in UNREADABLE]
    out = {"credits": 0, "bad": [], "unread": [p["id"] for p in passages if p["id"] in UNREADABLE], "failed": None}
    if not ask:
        return out
    best, used = {}, 0
    while True:
        try:
            got = scrape(url)
        except Exception as e:  # a failed read is no verdict, not a crash
            out.update(failed="later_read" if used else "first_read", why=_why(e), bad=[], unread=[])
            return out
        used += 1
        out["credits"] += got["credits"]
        read = reader_of(got["markdown"])
        for p in ask:
            verdict = read(p["text"])[0]
            if p["id"] not in best or RANK[verdict] < RANK[best[p["id"]]]:
                best[p["id"]] = verdict
        if used >= readings or all(v == "ok" or i in READER_ARTEFACTS for i, v in best.items()):
            break
        if out["credits"] + got["credits"] > budget:  # another reading at the last one's price would pass the budget
            out.update(failed="budget", bad=[], unread=[])
            return out
    if all(v == "not found" for v in best.values()):  # none of the file's words: a block page or an empty reply, not a changed file
        out.update(failed="nothing_found", bad=[], unread=[])
        return out
    out["unread"], out["bad"] = [], []
    for p in passages:
        i = p["id"]
        if i in UNREADABLE or (i in READER_ARTEFACTS and best[i] != "ok"):
            out["unread"].append(i)
        elif best[i] != "ok":
            out["bad"].append(i)
    return out


# ---- the transport ---------------------------------------------------------------------------------------------------------

def olostep_scrape(key, *, host=HOST, port=443, tls=True, timeout=180):  # a file took 46 to 63 s on 5 Dec 2026: 60 cut some off
    """scrape(url) is {"markdown": the file as text, "credits": what the read cost}. Only an https address on a live host goes (a
    ValueError before any request otherwise); a reply from Olostep's cache is an error, because it may be older than today."""
    def scrape(url):
        u = urlsplit(url)
        if u.scheme != "https" or u.netloc.lower() not in LIVE_HOSTS:
            raise ValueError("not a file on a host this read may send to Olostep")
        data = call(key, "POST", "/v1/scrapes", {"url_to_scrape": url, "formats": ["markdown"]},
                    host=host, port=port, tls=tls, timeout=timeout, max_reply=MAX_PAGE)
        if not isinstance(data, dict):
            raise WatchError("bad_reply")
        if data.get("from_cache"):
            raise WatchError("cached")
        result = data.get("result")
        text = result.get("markdown_content") if isinstance(result, dict) else None
        if not isinstance(text, str):
            raise WatchError("bad_reply")
        cost = data.get("credits_consumed")
        return {"markdown": text, "credits": cost if type(cost) in (int, float) and math.isfinite(cost) and cost >= 0 else 1}

    return scrape


def credit_count(data):
    n = data.get("credits") if isinstance(data, dict) else None
    if type(n) not in (int, float) or not math.isfinite(n) or n < 0:
        raise WatchError("bad_reply")
    return n


def olostep_credits(key, *, host=HOST, port=443, tls=True, timeout=15):
    """credits() is the number of credits the account holds. The call costs none."""
    def credits():
        return credit_count(call(key, "GET", "/user/credits/info", host=host, port=port, tls=tls, timeout=timeout))

    return credits


# ---- what the author looked at by hand --------------------------------------------------------------------------------------

def hand_record(path, data, today=None):
    """{source id: {"date": "YYYY-MM-DD", "how": "copy" | "page"}} read from `path`, or a ValueError. Only a source Olostep does not
    read can be in it, and no date may be in the future."""
    record = json.loads(Path(path).read_text(encoding="utf-8"))
    today = today or _day(time.time())
    if not isinstance(record, dict):
        raise ValueError("the record is not a table of sources")
    for sid, entry in record.items():
        src = data["sources"].get(sid)
        if src is None or urlsplit(src["url"]).netloc.lower() in LIVE_HOSTS:
            raise ValueError(f"{sid}: not a source that is checked by hand")
        if not (isinstance(entry, dict) and set(entry) == {"date", "how"} and isinstance(entry["how"], str) and entry["how"] in HOW
                and isinstance(entry["date"], str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", entry["date"])):
            raise ValueError(f"{sid}: needs exactly a date (YYYY-MM-DD) and a how (copy or page)")
        date.fromisoformat(entry["date"])  # a ValueError when it is not a day of the calendar
        if entry["date"] > today:
            raise ValueError(f"{sid}: a date in the future")
    return record


# ---- the job ---------------------------------------------------------------------------------------------------------------

class Checks:
    """`data` is corpus/passages.json; `hand` the validated by-hand record; `scrape` and `credits` the transport (None: no daily
    read, the by-hand stamps are still served). status() answers from memory and never calls Olostep."""

    def __init__(self, data, hand, scrape=None, credits=None, *, clock=time.time, floor=FLOOR, per_run=PER_RUN):
        self.hand, self.scrape, self.credits, self.clock, self.floor, self.per_run = hand, scrape, credits, clock, floor, per_run
        by = {}
        for p in data["passages"]:
            by.setdefault(p["source"], []).append(p)
        self._live = {sid: (src["url"], by.get(sid, [])) for sid, src in data["sources"].items()
                      if urlsplit(src["url"]).netloc.lower() in LIVE_HOSTS}
        self.titles = {sid: src["title"] for sid, src in data["sources"].items()}  # every source, in the corpus order: the page lists them all, with or without a check on record
        self._seen = {}  # swapped in whole, so a request that is reading it never sees it change

    def status(self):
        """{"live": {source id: {"date", "bad", "unread"}}, "hand": the by-hand record, "titles": {source id: title}}; dates are days in India;
        a reading older than STALE is left out."""
        now = self.clock()
        live = {sid: {"date": _day(r["at"]), "bad": list(r["bad"]), "unread": list(r["unread"])}
                for sid, r in self._seen.items() if now - r["at"] <= STALE}
        return {"live": live, "hand": self.hand, "titles": self.titles}

    def run_once(self):
        """Read every live source once (up to READINGS times), keeping the last reading of a source whose read fails. Never raises."""
        if self.scrape is None or self.credits is None:
            return
        try:
            left = self.credits()
        except Exception as e:
            log.warning("daily read: the credit balance could not be read: %s", _why(e))
            return
        if type(left) not in (int, float) or not math.isfinite(left):
            log.warning("daily read: the credit balance is not a number")
            return
        if left < self.floor:
            log.warning("daily read: %s credits left, under the floor of %s: nothing read", left, self.floor)
            return
        spent = 0
        for sid, (url, passages) in self._live.items():
            if spent >= self.per_run:
                log.warning("daily read: this run's %s credits are spent: stopped before %s", self.per_run, sid)
                break
            try:
                out = read_passages(self.scrape, url, passages, budget=self.per_run - spent)
                spent += out["credits"]
                if out["failed"]:
                    log.warning("daily read: no verdict for %s: %s %s", sid, out["failed"], out.get("why", ""))
                    continue
                seen = dict(self._seen)
                seen[sid] = {"at": self.clock(), "bad": out["bad"], "unread": out["unread"]}
                self._seen = seen
                if out["bad"]:
                    log.warning("daily read: %s reads differently from the saved copy at: %s", sid, " ".join(out["bad"]))
            except Exception as e:  # a bug in one source must not stop the others
                log.warning("daily read: %s failed: %s", sid, type(e).__name__)

    def loop(self, sleep=time.sleep):
        sleep(FIRST_DELAY)
        while True:
            try:
                self.run_once()
            except Exception as e:
                log.warning("daily read: a run failed: %s", type(e).__name__)
            sleep(EVERY)

    def start(self):
        threading.Thread(target=self.loop, daemon=True, name="daily-read").start()


def from_env(environ, *, data=None, hand=None, start=True):
    """A Checks over the shipped corpus and by-hand record. It reads from Olostep only with OLOSTEP_DAILY_READ=1 and a key that can go
    in a header (a key alone spends nothing: the page watch uses the same key and costs no credits)."""
    if data is None:
        data = json.loads((ROOT / "corpus" / "passages.json").read_text(encoding="utf-8"))
    if hand is None:
        try:
            hand = hand_record(ROOT / "corpus" / "checked-by-hand.json", data)
        except (OSError, ValueError) as e:  # a broken record costs the by-hand stamps, not the app
            log.warning("the by-hand record is not used: %s", type(e).__name__)
            hand = {}
    scrape = credits = None
    key = (environ.get("OLOSTEP_API_KEY") or "").strip()
    if environ.get("OLOSTEP_DAILY_READ", "").strip() == "1" and key:
        if _KEY.fullmatch(key):
            scrape, credits = olostep_scrape(key), olostep_credits(key)
        else:
            log.warning("OLOSTEP_API_KEY holds a character a header cannot carry: the daily read stays off")
    checks = Checks(data, hand, scrape, credits)
    if scrape is not None and start:
        checks.start()
    return checks
