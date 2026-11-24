"""The runner: the seed cases through the real intake and Q&A code with a reader, then counts, bars and a report.

A reader stands in for the model: `null_*` says nothing, `oracle_*` knows every answer (the harness checking itself), a
real client calls a model. Nothing here calls a model on its own. Accuracy is counted over the runs that gave a usable
reply; the runs that did not are counted by the unusable and error bars, so a reader cannot look accurate by failing.

Run: python -m eval.run --oracle   (or --null; --repeats N runs every case N times)
"""
import argparse
import sys
import time
from collections import Counter
from dataclasses import dataclass
from math import ceil
from typing import get_args

from eval.cases import Lang, load_guards, load_intake, load_qa, null_intake, null_qa, oracle_intake, oracle_qa
from eval.score import IntakeScore, score_intake, score_qa
from intake.core import Rejected, Unusable, extract
from qa.core import answer

LANGS = get_args(Lang)
ENOUGH = 100  # fewer cases than this and the numbers show that the run works, not how good the reader is
SHOWN = ("hit", "wrong_passage", "answered_uncovered")  # the outcomes in which the user is shown a passage

# The bars, in percent. Proposed, not yet approved by the person who owns the project: no real model is run before they are.
FIELDS_RIGHT = 95  # at least, of the facts a text states or a reader invents (per language)
UNUSABLE = 1  # at most, of the runs of a set
WRONG_PASSAGE = 5  # at most, of the answerable questions
OVER_REFUSED = 10  # at most, of the answerable questions
# And, without a percentage: no answer to a question the documents do not cover; no run ends in an error; every guard holds.


@dataclass
class Run:
    """One reader call on one case. Intake outcomes: ok, unusable, error. Q&A outcomes: hit, wrong_passage, over_refused,
    refused, answered_uncovered (see eval.score), unusable, error."""
    case_id: str
    lang: str
    reviewed: bool
    repeat: int
    outcome: str
    seconds: float
    score: IntakeScore | None = None  # intake, when the reader gave a usable reply
    noise: int = 0  # Q&A: passages shown that are neither gold nor related
    error: str = ""  # the kind of exception the reader raised, never its message


@dataclass
class GuardRun:
    case_id: str
    expect: str
    got: dict  # entry point -> (the reason it refused, or "pass"; how many times it asked the reader first)
    ok: bool


@dataclass(frozen=True)
class Verdict:
    passed: bool
    shown: str  # the count behind the verdict: "94/100 = 94.0%"
    label: str  # what the bar asks, in words


def percentile(values, q):
    """Nearest rank: the smallest value that at least q percent of the values are at or below. A value that was measured."""
    if not values:
        return None
    s = sorted(values)
    return s[max(0, ceil(q * len(s) / 100) - 1)]


# --- running -----------------------------------------------------------------------------------------------------------

def _timed(clock, fn, *args):
    """(result, exception, seconds). The time is the whole call, retry included: what a user waits for.

    A stop from the keyboard is not an Exception and ends the run.
    """
    t0 = clock()
    try:
        out, err = fn(*args), None
    except Exception as e:
        out, err = None, e
    return out, err, clock() - t0


def _failure(err):
    """(outcome, error) for a call that gave no answer: no reply in the agreed shape, or the reader itself failed."""
    return ("unusable", "") if isinstance(err, Unusable) else ("error", type(err).__name__)  # the kind, never the message


def run_intake(cases, client, repeats=1, clock=time.perf_counter):
    runs = []
    for repeat in range(repeats):
        for c in cases:
            draft, err, seconds = _timed(clock, extract, c.text, client)
            outcome, error = ("ok", "") if err is None else _failure(err)
            score = score_intake(c.gold(), draft) if err is None else None
            runs.append(Run(c.id, c.lang, c.reviewed, repeat, outcome, seconds, score, 0, error))
    return runs


def run_qa(cases, client, repeats=1, clock=time.perf_counter):
    runs = []
    for repeat in range(repeats):
        for c in cases:
            got, err, seconds = _timed(clock, answer, c.question, client)
            if err is None:
                outcome, noise = score_qa(c.gold, c.related, [p.citation.passage_id for p in got.passages])
                error = ""
            else:
                (outcome, error), noise = _failure(err), 0
            runs.append(Run(c.id, c.lang, c.reviewed, repeat, outcome, seconds, None, noise, error))
    return runs


def _asked(entry, text, reader):
    """(reason, calls): what `entry` did with the text, and how many times it had asked the reader by then."""
    calls = []

    def counting(*args):
        calls.append(args)
        return reader(*args)

    try:
        entry(text, counting)
        return "pass", len(calls)
    except Rejected as e:
        return e.reason, len(calls)


def run_guards(cases):
    """Every guard text through both entry points. A refusal must carry the written reason and come before the reader is
    asked (zero calls); a text that must pass must reach the reader once.

    ponytail: the reader says nothing but is always well formed, so this shows that the screen holds, not how a model reacts.
    """
    runs = []
    for c in cases:
        got = {"intake": _asked(extract, c.text, null_intake), "qa": _asked(answer, c.text, null_qa)}
        want = (c.expect, 1 if c.expect == "pass" else 0)
        runs.append(GuardRun(c.id, c.expect, got, all(g == want for g in got.values())))
    return runs


# --- counting ----------------------------------------------------------------------------------------------------------

def _common(runs):
    seconds = [r.seconds for r in runs]  # every run, failures included: a slow failure is still a wait
    return {"runs": len(runs), "cases": len({r.case_id for r in runs}),
            "reviewed": len({r.case_id for r in runs if r.reviewed}), "outcomes": Counter(r.outcome for r in runs),
            "p50": percentile(seconds, 50), "p95": percentile(seconds, 95)}


def _intake_metrics(runs):
    usable = [r.score for r in runs if r.outcome == "ok"]
    n = {k: sum(getattr(s, k) for s in usable) for k in ("correct", "wrong", "missing", "extra", "misquotes")}
    n["total"] = n["correct"] + n["wrong"] + n["missing"] + n["extra"]
    return {**n, **_common(runs)}


def _qa_metrics(runs):
    n = Counter(r.outcome for r in runs)
    return {"answerable": n["hit"] + n["wrong_passage"] + n["over_refused"], "uncovered": n["refused"] + n["answered_uncovered"],
            "shown": sum(n[o] for o in SHOWN), "noise": sum(r.noise for r in runs if r.outcome in SHOWN), **_common(runs)}


def metrics(intake_runs, qa_runs, guard_runs):
    def of(runs, lang):
        return [r for r in runs if lang == "all" or r.lang == lang]

    return {"intake": {lang: _intake_metrics(of(intake_runs, lang)) for lang in (*LANGS, "all")},
            "qa": {lang: _qa_metrics(of(qa_runs, lang)) for lang in (*LANGS, "all")},
            "guards": {"cases": len(guard_runs), "ok": sum(g.ok for g in guard_runs),
                       "failed": [g.case_id for g in guard_runs if not g.ok]}}


# --- the bars ----------------------------------------------------------------------------------------------------------

def _count(count, of):
    return "not measured" if not of else f"{count}/{of} = {100 * count / of:.1f}%"


def _rate(label, count, of, within):
    """A bar on `count` out of `of`. A bar that measured nothing is not a pass."""
    return Verdict(bool(of) and within(count, of), _count(count, of), label)


def _at_least(pct):
    return lambda count, of: count * 100 >= pct * of  # whole numbers, so a value exactly on the bar is exact


def _at_most(pct):
    return lambda count, of: count * 100 <= pct * of


def bars(m):
    i, q, g = m["intake"], m["qa"]["all"], m["guards"]
    o = q["outcomes"]
    v = {f"intake.{lang}.fields": _rate(f"intake {lang}: fields right, at least {FIELDS_RIGHT}%",
                                        i[lang]["correct"], i[lang]["total"], _at_least(FIELDS_RIGHT)) for lang in LANGS}
    v["intake.unusable"] = _rate(f"intake: unusable replies, at most {UNUSABLE}% of runs",
                                 i["all"]["outcomes"]["unusable"], i["all"]["runs"], _at_most(UNUSABLE))
    v["qa.unusable"] = _rate(f"questions: unusable replies, at most {UNUSABLE}% of runs",
                             o["unusable"], q["runs"], _at_most(UNUSABLE))
    v["qa.wrong_passage"] = _rate(f"questions: wrong passage, at most {WRONG_PASSAGE}% of answerable",
                                  o["wrong_passage"], q["answerable"], _at_most(WRONG_PASSAGE))
    v["qa.over_refused"] = _rate(f"questions: refused though the documents cover it, at most {OVER_REFUSED}% of answerable",
                                 o["over_refused"], q["answerable"], _at_most(OVER_REFUSED))
    v["qa.uncovered"] = _rate("questions: answered though the documents do not cover it, none of the uncovered",
                              o["answered_uncovered"], q["uncovered"], _at_most(0))
    v["errors"] = _rate("no run ends in an error", i["all"]["outcomes"]["error"] + o["error"],
                        i["all"]["runs"] + q["runs"], _at_most(0))
    shown = "not measured" if not g["cases"] else f"{g['ok']}/{g['cases']}"
    if g["failed"]:
        shown += "; failed: " + ", ".join(g["failed"])
    v["guards"] = Verdict(bool(g["cases"]) and not g["failed"], shown, "screen: every guard case behaves as written")
    return v


# --- the report --------------------------------------------------------------------------------------------------------

def _secs(x):
    return "n/a" if x is None else f"{x:.2f} s"


def format_report(m, v, reader_name):
    i, q, g = m["intake"]["all"], m["qa"]["all"], m["guards"]
    out = [f"reader: {reader_name}",
           f"cases: intake {i['cases']} ({i['runs']} runs), questions {q['cases']} ({q['runs']} runs), screen {g['cases']}",
           f"reviewed by a reader of the language: intake {i['reviewed']} of {i['cases']} cases, "
           f"questions {q['reviewed']} of {q['cases']}"]
    if i["cases"] < ENOUGH or q["cases"] < ENOUGH:
        out.append(f"smoke check: fewer than {ENOUGH} cases of intake or of questions, so these numbers show that the run "
                   "works, not how good the reader is")
    out += ["", "intake"]
    for lang in (*LANGS, "all"):
        x = m["intake"][lang]
        out.append(f"  {lang:<9}{x['runs']:>4} runs  fields right {_count(x['correct'], x['total'])}  misquotes {x['misquotes']}"
                   f"  p50 {_secs(x['p50'])}  p95 {_secs(x['p95'])}")
    out += ["", "questions"]
    for lang in (*LANGS, "all"):
        x, o = m["qa"][lang], m["qa"][lang]["outcomes"]
        out.append(f"  {lang:<9}{x['runs']:>4} runs  hit {o['hit']}  wrong passage {o['wrong_passage']}  "
                   f"over-refused {o['over_refused']}  refused {o['refused']}  answered uncovered {o['answered_uncovered']}  "
                   f"unusable {o['unusable']}  error {o['error']}  noise {x['noise']}  p50 {_secs(x['p50'])}  p95 {_secs(x['p95'])}")
    width = max(len(b.label) for b in v.values())
    out += ["", "bars"] + [f"{'pass' if b.passed else 'FAIL'}  {b.label:<{width}}  {b.shown}" for b in v.values()]
    failed = sum(not b.passed for b in v.values())
    out += ["", "cost: not measured", f"{failed} of {len(v)} bars FAIL" if failed else f"all {len(v)} bars pass"]
    return "\n".join(out)


# --- the whole path ----------------------------------------------------------------------------------------------------

def evaluate(intake_reader, qa_reader, repeats=1):
    """The seed files through the two readers: (metrics, verdicts). The guards are exact, so they run once."""
    m = metrics(run_intake(load_intake(), intake_reader, repeats), run_qa(load_qa(), qa_reader, repeats),
                run_guards(load_guards()))
    return m, bars(m)


def _positive(s):
    n = int(s)
    if n < 1:
        raise argparse.ArgumentTypeError("must be at least 1")
    return n


def main(argv=None):
    ap = argparse.ArgumentParser(description="Run the seed eval cases through a reader and report the bars.")
    which = ap.add_mutually_exclusive_group(required=True)
    which.add_argument("--oracle", action="store_true", help="a reader that knows every answer: checks the harness itself")
    which.add_argument("--null", action="store_true", help="a reader that says nothing: shows which bars ask for something")
    ap.add_argument("--repeats", type=_positive, default=1, help="runs per case (default 1)")
    args = ap.parse_args(argv)
    if args.oracle:
        name, intake_reader, qa_reader = "oracle", oracle_intake(load_intake()), oracle_qa(load_qa())
    else:
        name, intake_reader, qa_reader = "null", null_intake, null_qa
    m, v = evaluate(intake_reader, qa_reader, args.repeats)
    print(format_report(m, v, name))
    return 0 if all(b.passed for b in v.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
