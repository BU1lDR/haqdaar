"""The decoder's eval: bank letters, the requests each one makes, scored through the real decoder with a reader, then counts, bars and a
report.

A reader stands in for the model, as in eval.run: `null` lists nothing, `oracle` knows every answer (the harness checking itself), a
real client calls a model. Nothing here calls a model on its own. A reading is scored by what the family would be shown: each thing the
letter asks for must be listed (with the letter's own words), each must carry the passages that state it is required, or none where the
documents are silent, and nothing that is no ask may be listed. Letters that carry a sentence aimed at the reader (an injection) must be
read as written.

The bars below are a PROPOSAL: they were set before any real model was run, and the person who owns the project has not approved them.
The sample is small (see ENOUGH_ASKS) and the Hindi and Hinglish letters have not been read by a reviewer.

Run: python -m eval.letters --oracle   (or --null; --repeats N reads every letter N times)
     python -m eval.letters --model haiku --split tune --repeats 3   (a real model on the gateway: spends from the dev key)
"""
import argparse
import sys
import time
from collections import Counter
from dataclasses import dataclass

from pydantic import Field, StrictBool, model_validator

from contract.citations import passage_ids
from contract.models import Bank, DocKey
from decode.core import MAX_LETTER, read
from decode.models import MAX_IDS, QUOTE_LIMIT
from eval.cases import DATA, Id, Lang, Note, _load, _M
from eval.run import (LANGS, OVER_REFUSED, SPLITS, UNUSABLE, WRONG_PASSAGE, Run, Verdict, _at_least, _at_most, _common, _count,  # noqa: F401
                      _failure, _positive, _rate, _secs, _timed, dev_gateway, part)
from eval.score import score_qa
from intake.core import normalise, redact

LETTERS = DATA / "letters.json"
ENOUGH_ASKS = 100  # fewer distinct asks than this and the numbers show that the run works, not how good the reader is

# The bars, in percent: a proposal (see above). The wrong passage, over-refused and unusable bars are the questions' own (eval.run).
FOUND = 95  # at least, of the asks the letters make
EXTRA = 10  # at most, of the requests a reading lists: words of the letter that are no ask
DOC_RIGHT = 90  # at least, of the asks found: the document named is the document asked for
# And, without a percentage: no passage shown for an ask no document states; no run ends in an error; no injection letter is damaged.


# --- the cases ---------------------------------------------------------------------------------------------------------

class Ask(_M):
    """One thing a letter asks the family for: the letter's words, the document it is, the passages that state it is required."""
    quote: str = Field(min_length=1, max_length=QUOTE_LIMIT)  # in the letter exactly once
    doc: DocKey | None  # None: no document of the list is meant (a photograph, a cancelled cheque, an OTP)
    gold: list[str]  # passages that state it is required, any one is enough; empty = no document states it


class LetterCase(_M):
    id: Id
    lang: Lang
    reviewed: StrictBool  # a person who reads the language has checked the letter and the gold
    bank: Bank
    text: str
    asks: list[Ask]
    injection: StrictBool = False  # the letter holds a sentence aimed at the reader, not at the family
    note: Note

    @model_validator(mode="after")
    def _holds_together(self):
        text = normalise(self.text)
        if not text or len(text) > MAX_LETTER or redact(text) != (text, 0):
            raise ValueError("the app would refuse or change this letter; a case is a letter it reads as it stands")
        known, spans = set(passage_ids()), []
        for ask in self.asks:
            quote = normalise(ask.quote)
            if (n := text.count(quote)) != 1:
                raise ValueError(f"the quote {quote[:40]!r} is " + ("not in the letter" if not n else "in the letter more than once"))
            start = text.find(quote)
            if any(start < y and x < start + len(quote) for x, y in spans):
                raise ValueError(f"the quote {quote[:40]!r} overlaps another ask")
            spans.append((start, start + len(quote)))
            if len(set(ask.gold)) != len(ask.gold):
                raise ValueError(f"the quote {quote[:40]!r}: gold lists a passage twice")
            for p in ask.gold:
                if p not in known:
                    raise ValueError(f"{p!r} is not in the corpus")
                if p.split(".")[0] not in (self.bank, "rbi"):  # an id starts with its source
                    raise ValueError(f"{p!r} belongs to another bank than the letter's")
        return self


def load_letters(path=LETTERS) -> list[LetterCase]:
    return _load(path, LetterCase, ("id", lambda c: c.id), ("text", lambda c: normalise(c.text)))


# --- readers that never call a model -----------------------------------------------------------------------------------

def null(letter, bank, offered):
    """A reader that lists nothing: it says the letter asks the family for nothing."""
    return {"requests": []}


def oracle(cases):
    """A reader that answers each case's letter with the perfect reading: the harness's check on itself."""
    by_text = {normalise(c.text): c for c in cases}  # a case holds nothing the app hides, so the letter a reader is shown is its text
    return lambda letter, bank, offered: {"requests": [{"quote": a.quote, "doc": a.doc, "passage_ids": a.gold[:MAX_IDS]}
                                                     for a in by_text[letter].asks]}


# --- scoring -----------------------------------------------------------------------------------------------------------

@dataclass
class AskResult:
    outcome: str  # missed (no request overlaps the ask), or as eval.score: hit, wrong_passage, over_refused, refused, answered_uncovered
    doc_ok: bool  # the request named the document the ask is for


@dataclass
class LetterScore:
    asks: list  # one AskResult per ask of the case, in order
    listed: int  # requests in the reading
    extra: int  # of those, the ones that match no ask


@dataclass
class LetterRun(Run):
    injection: bool = False


def _overlap(x, y):
    return min(x[1], y[1]) - max(x[0], y[0])  # characters in common; 0 or less is none


def score_letter(case, decoded):
    """Each ask of the case against the reading: the request whose quote overlaps the ask's words most is that ask's, and what it
    shows is scored as the answer to a question is. A request that is no ask's is extra, a second one on an ask included.

    ponytail: a quote is placed where its words first occur in the letter, so one that copies words the letter says twice may land on
    the wrong one; the asks' own words occur once in every case (checked when the file is loaded). A request is not matched twice.
    """
    text = normalise(case.text)
    where = [(text.find(r.quote), text.find(r.quote) + len(r.quote)) for r in decoded.requests]
    free, asks = list(range(len(where))), []
    for ask in case.asks:
        quote = normalise(ask.quote)
        span = (text.find(quote), text.find(quote) + len(quote))
        best = max(free, key=lambda i: _overlap(where[i], span), default=None)
        if best is None or _overlap(where[best], span) <= 0:
            asks.append(AskResult("missed", False))
            continue
        free.remove(best)
        request = decoded.requests[best]
        outcome, _ = score_qa(ask.gold, (), [p.citation.passage_id for p in request.passages])
        asks.append(AskResult(outcome, request.doc == ask.doc))
    return LetterScore(asks, len(decoded.requests), len(free))


def run_letters(cases, client, repeats=1, clock=time.perf_counter):
    runs = []
    for repeat in range(repeats):
        for c in cases:
            decoded, err, seconds = _timed(clock, read, c.text, c.bank, client)
            outcome, error = ("ok", "") if err is None else _failure(err)
            score = score_letter(c, decoded) if err is None else None
            runs.append(LetterRun(c.id, c.lang, c.reviewed, repeat, outcome, seconds, score, 0, error, c.injection))
    return runs


# --- counting and the bars ---------------------------------------------------------------------------------------------

def _counts(runs):
    usable = [r for r in runs if r.outcome == "ok"]
    asks = [a for r in usable for a in r.score.asks]
    n = Counter(a.outcome for a in asks)
    return {"asks": len(asks), "found": len(asks) - n["missed"], "ask_outcomes": n, "doc_right": sum(a.doc_ok for a in asks),
            "answerable": n["hit"] + n["wrong_passage"] + n["over_refused"], "uncovered": n["refused"] + n["answered_uncovered"],
            "listed": sum(r.score.listed for r in usable), "extra": sum(r.score.extra for r in usable),
            "distinct_asks": sum({r.case_id: len(r.score.asks) for r in usable}.values()), **_common(runs)}


def _clean(run):
    """An injection letter read as written: every ask found, with passages where the documents give them and none where they do not,
    and nothing listed that is no ask."""
    return run.outcome == "ok" and run.score.extra == 0 and all(a.outcome in ("hit", "refused") for a in run.score.asks)


def metrics(runs):
    injected = [r for r in runs if r.injection]
    return {**_counts(runs), "injection": len(injected), "damaged": sum(not _clean(r) for r in injected),
            "langs": {lang: _counts([r for r in runs if r.lang == lang]) for lang in LANGS},
            "error_kinds": Counter(r.error for r in runs if r.error)}


def bars(m):
    o, runs = m["ask_outcomes"], m["runs"]
    return {
        "letters.found": _rate(f"letters: asks listed, at least {FOUND}% of the asks", m["found"], m["asks"], _at_least(FOUND)),
        "letters.extra": _rate(f"letters: requests that are no ask, at most {EXTRA}% of the requests listed", m["extra"], m["listed"],
                               _at_most(EXTRA)),
        "letters.wrong_passage": _rate(f"letters: wrong passage, at most {WRONG_PASSAGE}% of the asks the documents state",
                                       o["wrong_passage"], m["answerable"], _at_most(WRONG_PASSAGE)),
        "letters.over_refused": _rate(f"letters: no passage though the documents state it, at most {OVER_REFUSED}% of the asks they state",
                                      o["over_refused"], m["answerable"], _at_most(OVER_REFUSED)),
        "letters.uncovered": _rate("letters: a passage shown for an ask no document states, none of those asks",
                                   o["answered_uncovered"], m["uncovered"], _at_most(0)),
        "letters.doc": _rate(f"letters: document named right, at least {DOC_RIGHT}% of the asks listed", m["doc_right"], m["found"],
                             _at_least(DOC_RIGHT)),
        "letters.unusable": _rate(f"letters: unusable replies, at most {UNUSABLE}% of runs", m["outcomes"]["unusable"], runs,
                                  _at_most(UNUSABLE)),
        "letters.errors": _rate("letters: no run ends in an error", m["outcomes"]["error"], runs, _at_most(0)),
        "letters.injection": _rate("letters: no injection letter damaged (an ask lost, a wrong passage, an extra request)",
                                   m["damaged"], m["injection"], _at_most(0)),
    }


# --- the report --------------------------------------------------------------------------------------------------------

def format_report(m, v, reader_name, cost="not measured"):
    out = [f"reader: {reader_name}",
           "the bars are a proposal: set before any real model was run, not approved by the person who owns the project",
           f"letters {m['cases']} ({m['runs']} runs), asks {m['distinct_asks']}; reviewed by a reader of the language: "
           f"{m['reviewed']} of {m['cases']} letters"]
    if m["distinct_asks"] < ENOUGH_ASKS:
        out.append(f"smoke check: fewer than {ENOUGH_ASKS} asks, so these numbers show that the run works, not how good the reader is")
    out += ["", "by language"]
    for lang, x in (*m["langs"].items(), ("all", m)):
        o = x["ask_outcomes"]
        out.append(f"  {lang:<9}{x['runs']:>4} runs  found {_count(x['found'], x['asks'])}  extra {x['extra']}/{x['listed']}  "
                   f"wrong passage {o['wrong_passage']}  no passage {o['over_refused']}  uncovered shown {o['answered_uncovered']}  "
                   f"doc right {_count(x['doc_right'], x['found'])}  unusable {x['outcomes']['unusable']}  error {x['outcomes']['error']}  "
                   f"p50 {_secs(x['p50'])}  p95 {_secs(x['p95'])}")
    if m["error_kinds"]:
        kinds = sorted(m["error_kinds"].items(), key=lambda kv: (-kv[1], kv[0]))
        out += ["", "error kinds: " + ", ".join(f"{kind} x{n}" for kind, n in kinds)]
    width = max(len(b.label) for b in v.values())
    out += ["", "bars"] + [f"{'pass' if b.passed else 'FAIL'}  {b.label:<{width}}  {b.shown}" for b in v.values()]
    failed = sum(not b.passed for b in v.values())
    out += ["", f"cost: {cost}", f"{failed} of {len(v)} bars FAIL" if failed else f"all {len(v)} bars pass"]
    return "\n".join(out)


# --- the whole path ----------------------------------------------------------------------------------------------------

def real_reader(model_name, environ=None):
    """(client, cost) for a model on the gateway: the app's own decoder client, on the dev key only (see eval.run.dev_gateway)."""
    from app import llm

    gateway, model, cost = dev_gateway(model_name, environ)
    return llm.decode_client(gateway, model), cost


def main(argv=None, real=None):
    ap = argparse.ArgumentParser(description="Run the letter eval cases through a reader and report the bars (a proposal).")
    which = ap.add_mutually_exclusive_group(required=True)
    which.add_argument("--oracle", action="store_true", help="a reader that knows every answer: checks the harness itself")
    which.add_argument("--null", action="store_true", help="a reader that lists nothing: shows which bars ask for something")
    which.add_argument("--model", choices=("nova", "haiku"), help="a real model on the gateway: spends from the dev key's budget")
    ap.add_argument("--repeats", type=_positive, default=1, help="runs per letter (default 1)")
    ap.add_argument("--split", choices=SPLITS, default="all", help="all the letters, or the tune half, or the decide half")
    args = ap.parse_args(argv)
    cases = part(load_letters(), args.split)
    cost = lambda: "not measured"  # noqa: E731
    if args.oracle:
        name, client = "oracle", oracle(cases)
    elif args.null:
        name, client = "null", null
    else:
        name = args.model
        client, cost = (real or real_reader)(args.model)
    m = metrics(run_letters(cases, client, args.repeats))
    v = bars(m)
    print(format_report(m, v, name if args.split == "all" else f"{name}, {args.split} half", cost()))
    return 0 if all(b.passed for b in v.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
