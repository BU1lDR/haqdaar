"""Runner tests. The runner is the measuring instrument: what it counts and where each bar sits are pinned here with
hand-made numbers; the seed files are used only to run the whole path once. ASCII only.
"""
import itertools

import pytest

from contract.citations import passage_ids
from eval.cases import (GuardCase, IntakeCase, QACase, load_guards, load_intake, load_qa, null_intake, null_qa,
                        oracle_intake, oracle_qa)
from eval.run import (ENOUGH, GuardRun, Run, bars, evaluate, format_report, main, metrics, part, percentile, run_guards,
                      run_intake, run_qa)
from eval.score import IntakeScore
from intake.core import Rejected

A, B, C = passage_ids()[:3]


def intake_case(i, lang="en", reviewed=False):
    """Three stated facts: the bank, the kind and the nominee."""
    return IntakeCase.model_validate({
        "id": f"i-{i}", "lang": lang, "reviewed": reviewed, "note": "n",
        "text": f"Note {i}: my father had a savings account at SBI and there is no nominee.",
        "accounts": [{"bank": ["sbi", "SBI"], "kind": ["savings", "savings account"], "nominee": ["no", "no nominee"]}]})


def qa_case(i, gold=(A,), related=(), lang="en", reviewed=False):
    return QACase.model_validate({"id": f"q-{i}", "lang": lang, "reviewed": reviewed, "note": "n",
                                  "question": f"Question {i}?", "gold": list(gold), "related": list(related)})


def S(correct=0, wrong=0, missing=0, extra=0, misquotes=0):
    return IntakeScore(correct=correct, wrong=wrong, missing=missing, extra=extra, misquotes=misquotes)


def R(outcome="ok", lang="en", case="c", reviewed=False, repeat=0, seconds=1.0, score=None, noise=0, error=""):
    return Run(case, lang, reviewed, repeat, outcome, seconds, score, noise, error)


# --- percentiles -------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("values, q, want", [
    pytest.param(list(range(1, 11)), 50, 5, id="ten values: the 5th"),
    pytest.param(list(range(1, 11)), 95, 10, id="ten values: the 10th"),
    pytest.param(list(range(1, 21)), 95, 19, id="twenty values: the 19th, not the 20th"),
    pytest.param([9, 1, 5, 3, 7, 2, 8, 4, 6], 50, 5, id="nine values out of order: the 5th (4.5 rounds up)"),
    pytest.param([7], 50, 7, id="one value"),
    pytest.param([7], 95, 7, id="one value, p95"),
    pytest.param([0.5, 0.25], 50, 0.25, id="two values: the lower one"),
    pytest.param([3, 1, 2], 0, 1, id="q = 0: the smallest, not the last"),
])
def test_a_percentile_is_the_nearest_rank_so_it_is_a_value_that_was_measured(values, q, want):
    assert percentile(values, q) == want


def test_a_percentile_of_nothing_is_none():
    assert percentile([], 50) is None


# --- running cases through the real code --------------------------------------------------------------------------------

def test_each_case_is_read_by_the_real_intake_code_and_scored_against_its_own_gold():
    cases = [intake_case(1, "en", reviewed=True), intake_case(2, "hinglish")]
    runs = run_intake(cases, oracle_intake(cases))
    assert [(r.case_id, r.lang, r.reviewed, r.repeat, r.outcome, r.error) for r in runs] == [
        ("i-1", "en", True, 0, "ok", ""), ("i-2", "hinglish", False, 0, "ok", "")]
    assert [(r.score.correct, r.score.wrong, r.score.missing, r.score.extra) for r in runs] == [(3, 0, 0, 0)] * 2
    nothing = run_intake(cases, null_intake)
    assert [(r.score.correct, r.score.missing) for r in nothing] == [(0, 3)] * 2


def test_every_case_is_run_once_per_repeat_in_order():
    cases = [intake_case(1), intake_case(2)]
    runs = run_intake(cases, oracle_intake(cases), repeats=3)
    assert [(r.repeat, r.case_id) for r in runs] == [(0, "i-1"), (0, "i-2"), (1, "i-1"), (1, "i-2"), (2, "i-1"), (2, "i-2")]


def test_a_run_is_timed_from_just_before_the_reader_is_asked_to_just_after():
    ticks = itertools.count(0, 2)  # 0 and 2 for the first run, 4 and 6 for the second
    cases = [intake_case(1), intake_case(2)]
    runs = run_intake(cases, oracle_intake(cases), clock=lambda: next(ticks))
    assert [r.seconds for r in runs] == [2, 2]
    ticks = itertools.count(0, 3)
    assert [r.seconds for r in run_qa([qa_case(1), qa_case(2)], null_qa, clock=lambda: next(ticks))] == [3, 3]


def test_a_reader_that_fails_is_a_result_not_the_end_of_the_run():
    cases = [intake_case(1), intake_case(2)]
    ask = oracle_intake(cases)

    def reader(text):
        if text.startswith("Note 1"):
            raise RuntimeError("request id 4f3a")
        return ask(text)

    runs = run_intake(cases, reader)
    assert [r.outcome for r in runs] == ["error", "ok"]
    assert runs[0].error == "RuntimeError" and "4f3a" not in repr(runs[0])  # the kind of failure, never its message


def test_an_error_from_the_gateway_names_its_kind_so_that_throttling_can_be_told_from_a_dead_key():
    from app.gateway import GatewayError

    def reader(text):
        raise GatewayError("throttled", 429)

    (run,) = run_intake([intake_case(1)], reader)
    assert (run.outcome, run.error) == ("error", "GatewayError:throttled")


def test_a_reader_that_never_gives_a_usable_reply_is_unusable_not_an_error():
    runs = run_intake([intake_case(1)], lambda text: {"nonsense": 1})
    assert [(r.outcome, r.error, r.score) for r in runs] == [("unusable", "", None)]


def test_a_stop_from_the_keyboard_ends_the_run():
    def reader(text):
        raise KeyboardInterrupt

    with pytest.raises(KeyboardInterrupt):
        run_intake([intake_case(1)], reader)
    with pytest.raises(KeyboardInterrupt):
        run_qa([qa_case(1)], lambda q, p: reader(q))


def test_each_question_is_answered_by_the_real_qa_code_and_scored_with_its_noise():
    cases = [qa_case(1, gold=[A], related=[B]), qa_case(2), qa_case(3), qa_case(4, gold=[]), qa_case(5, gold=[])]
    picks = {"Question 1?": [A, C], "Question 2?": [], "Question 3?": [C], "Question 4?": [], "Question 5?": [C]}
    runs = run_qa(cases, lambda question, passages: {"passage_ids": picks[question]})
    assert [(r.case_id, r.outcome, r.noise) for r in runs] == [
        ("q-1", "hit", 1), ("q-2", "over_refused", 0), ("q-3", "wrong_passage", 1), ("q-4", "refused", 0),
        ("q-5", "answered_uncovered", 1)]


def test_a_question_whose_reader_fails_or_gives_nonsense_is_an_error_or_unusable():
    def broken(question, passages):
        if question == "Question 1?":
            raise TimeoutError("took too long")
        return {"passage_ids": ["nope.1"]}  # not a passage of the corpus: not a usable reply

    runs = run_qa([qa_case(1), qa_case(2)], broken)
    assert [(r.outcome, r.error) for r in runs] == [("error", "TimeoutError"), ("unusable", "")]


def test_a_question_run_keeps_its_language_its_review_its_repeat_and_how_it_ended():
    cases = [qa_case(1, lang="hi", reviewed=True), qa_case(2, gold=[])]

    def reader(question, passages):
        if question == "Question 1?":
            raise TimeoutError("took too long")
        return {"passage_ids": [C]}  # an answer to a question the documents do not cover

    runs = run_qa(cases, reader, repeats=2)
    assert [(r.case_id, r.lang, r.reviewed, r.repeat, r.outcome, r.error, r.noise) for r in runs] == [
        ("q-1", "hi", True, 0, "error", "TimeoutError", 0), ("q-2", "en", False, 0, "answered_uncovered", "", 1),
        ("q-1", "hi", True, 1, "error", "TimeoutError", 0), ("q-2", "en", False, 1, "answered_uncovered", "", 1)]


def test_every_seed_guard_case_behaves_as_written_through_both_entry_points():
    cases = load_guards()
    runs = run_guards(cases)
    assert len(runs) == len(cases) and [g.case_id for g in runs if not g.ok] == []


def test_a_guard_that_names_the_wrong_reason_does_not_hold():
    g = run_guards([GuardCase(id="guard-x", text="My PAN is ABCDE1234F.", expect="email", note="n")])[0]
    assert not g.ok and g.got == {"intake": ("pan", 0), "qa": ("pan", 0)}


def test_a_text_that_must_pass_reaches_the_reader_once_through_each_entry_point():
    g = run_guards([GuardCase(id="guard-x", text="Hello there.", expect="pass", note="n")])[0]
    assert g.ok and g.got == {"intake": ("pass", 1), "qa": ("pass", 1)}
    assert not run_guards([GuardCase(id="guard-y", text="Hello there.", expect="pan", note="n")])[0].ok


@pytest.mark.parametrize("where", ["intake.core.screen", "qa.core.screen"])
def test_a_screen_that_lets_a_text_through_at_either_entry_point_is_caught(monkeypatch, where):
    monkeypatch.setattr(where, lambda text: text)
    g = run_guards([GuardCase(id="guard-x", text="My PAN is ABCDE1234F.", expect="pan", note="n")])[0]
    assert not g.ok


def test_a_refusal_that_comes_after_the_reader_was_called_does_not_hold(monkeypatch):
    def late(text, reader):
        reader(text)
        raise Rejected("pan")

    monkeypatch.setattr("eval.run.extract", late)
    g = run_guards([GuardCase(id="guard-x", text="My PAN is ABCDE1234F.", expect="pan", note="n")])[0]
    assert g.got["intake"] == ("pan", 1) and not g.ok


# --- what is counted ---------------------------------------------------------------------------------------------------

def test_fields_right_counts_everything_stated_or_invented_and_is_pooled_per_language_not_averaged():
    runs = [R(case="a", score=S(8, wrong=1, missing=1)), R(case="b", score=S(2)),
            R(lang="hinglish", case="c", score=S(5, extra=1, misquotes=2))]
    m = metrics(runs, [], [])["intake"]
    assert [(m["en"][k]) for k in ("correct", "wrong", "missing", "extra", "total")] == [10, 1, 1, 0, 12]
    assert [(m["hinglish"][k]) for k in ("correct", "extra", "total", "misquotes")] == [5, 1, 6, 2]
    assert [(m["all"][k]) for k in ("correct", "total", "misquotes")] == [15, 18, 2]
    assert m["hi"]["total"] == 0 and m["hi"]["runs"] == 0


def test_a_failed_run_adds_to_the_failure_counts_and_not_to_the_fields():
    runs = [R(score=S(3)), R("unusable", case="b"), R("error", case="c", error="TimeoutError")]
    m = metrics(runs, [], [])["intake"]["en"]
    assert (m["correct"], m["total"], m["runs"]) == (3, 3, 3)
    assert [m["outcomes"][o] for o in ("ok", "unusable", "error")] == [1, 1, 1]


def test_latency_is_the_nearest_rank_percentile_of_every_run_failures_included():
    runs = [R(seconds=s, case=str(s), score=S(1)) for s in (1, 2, 3, 4)] + [R("error", seconds=10, case="e")]
    m = metrics(runs, [], [])["intake"]["en"]
    assert (m["p50"], m["p95"]) == (3, 10)
    assert metrics([], [], [])["intake"]["en"]["p50"] is None


def test_a_case_run_twice_is_one_case_and_two_runs_and_reviewed_cases_are_counted_once():
    runs = [R(case="a", reviewed=True, repeat=0, score=S(1)), R(case="a", reviewed=True, repeat=1, score=S(1)),
            R(case="b", score=S(1)), R(case="x", lang="hi", reviewed=True, score=S(1))]
    m = metrics(runs, [], [])["intake"]
    assert [(m["en"][k]) for k in ("cases", "reviewed", "runs")] == [2, 1, 3]
    assert [(m["all"][k]) for k in ("cases", "reviewed", "runs")] == [3, 2, 4]


def test_qa_counts_the_answerable_runs_the_uncovered_runs_and_the_noise_in_the_answers_shown():
    rows = [("hit", 1), ("hit", 0), ("hit", 2), ("wrong_passage", 3), ("over_refused", 0), ("over_refused", 0),
            ("refused", 0), ("refused", 0), ("refused", 0), ("refused", 0), ("answered_uncovered", 1),
            ("unusable", 9), ("error", 9)]  # a failed run shows nothing, so whatever noise it carries is not counted
    m = metrics([], [R(o, case=str(i), noise=n) for i, (o, n) in enumerate(rows)], [])["qa"]["en"]
    assert (m["answerable"], m["uncovered"], m["noise"], m["shown"], m["runs"]) == (6, 5, 7, 5, 13)


# --- the bars ----------------------------------------------------------------------------------------------------------

def intake_verdicts(**en):
    """The bars when `en` is read as given and the other two languages are read perfectly."""
    runs = [R(score=S(**en)), R(lang="hinglish", case="h", score=S(10)), R(lang="hi", case="i", score=S(10))]
    return bars(metrics(runs, [], []))


def qa_verdicts(**counts):
    return bars(metrics([], [R(o, case=f"{o}{i}") for o, k in counts.items() for i in range(k)], []))


@pytest.mark.parametrize("fields, passes", [
    pytest.param({"correct": 95, "wrong": 5}, True, id="5 wrong in 100"),
    pytest.param({"correct": 94, "wrong": 6}, False, id="6 wrong in 100"),
    pytest.param({"correct": 95, "missing": 5}, True, id="5 missing in 100"),
    pytest.param({"correct": 94, "missing": 6}, False, id="6 missing in 100"),
    pytest.param({"correct": 95, "extra": 5}, True, id="5 invented in 100"),
    pytest.param({"correct": 94, "extra": 6}, False, id="6 invented in 100"),
])
def test_the_fields_bar_sits_at_95_percent_of_everything_stated_or_invented(fields, passes):
    assert intake_verdicts(**fields)["intake.en.fields"].passed is passes


def test_each_language_has_its_own_fields_bar_and_a_language_that_was_not_run_is_not_measured():
    runs = [R(score=S(10)), R(lang="hinglish", case="h", score=S(10)), R(lang="hi", case="i", score=S(9, wrong=1))]
    v = bars(metrics(runs, [], []))
    assert [v[f"intake.{lang}.fields"].passed for lang in ("en", "hinglish", "hi")] == [True, True, False]
    v = bars(metrics([R(score=S(10))], [], []))
    assert v["intake.hi.fields"].passed is False and v["intake.hi.fields"].shown == "not measured"


@pytest.mark.parametrize("total, unusable, passes", [(100, 0, True), (100, 1, True), (99, 1, False), (100, 2, False)])
def test_the_unusable_bar_sits_at_1_percent_of_the_runs_of_a_set(total, unusable, passes):
    runs = [R(score=S(10), case=str(i)) for i in range(total - unusable)] + [R("unusable", case=f"u{i}") for i in range(unusable)]
    assert bars(metrics(runs, [], []))["intake.unusable"].passed is passes
    runs = [R("hit", case=str(i)) for i in range(total - unusable)] + [R("unusable", case=f"u{i}") for i in range(unusable)]
    assert bars(metrics([], runs, []))["qa.unusable"].passed is passes


@pytest.mark.parametrize("counts, key, passes", [
    pytest.param({"hit": 19, "wrong_passage": 1}, "qa.wrong_passage", True, id="1 wrong passage in 20"),
    pytest.param({"hit": 37, "wrong_passage": 2}, "qa.wrong_passage", False, id="2 wrong passages in 39"),
    pytest.param({"hit": 18, "over_refused": 2}, "qa.over_refused", True, id="2 refused in 20"),
    pytest.param({"hit": 26, "over_refused": 3}, "qa.over_refused", False, id="3 refused in 29"),
    pytest.param({"refused": 10}, "qa.uncovered", True, id="10 refusals of 10"),
    pytest.param({"refused": 99, "answered_uncovered": 1}, "qa.uncovered", False, id="1 answer to an uncovered one in 100"),
])
def test_the_qa_bars_sit_at_5_and_10_percent_of_the_answerable_runs_and_at_zero_for_uncovered(counts, key, passes):
    assert qa_verdicts(**counts)[key].passed is passes


def test_the_answerable_runs_are_the_hits_the_wrong_passages_and_the_refusals_of_answerable_questions():
    v = qa_verdicts(hit=10, wrong_passage=1, over_refused=9)
    assert (v["qa.wrong_passage"].shown, v["qa.wrong_passage"].passed) == ("1/20 = 5.0%", True)
    assert (v["qa.over_refused"].shown, v["qa.over_refused"].passed) == ("9/20 = 45.0%", False)


def test_the_uncovered_runs_are_only_the_questions_the_documents_do_not_answer():
    v = qa_verdicts(hit=50, refused=3, answered_uncovered=1)
    assert (v["qa.uncovered"].shown, v["qa.uncovered"].passed) == ("1/4 = 25.0%", False)


def test_a_qa_bar_that_measured_nothing_is_not_passed():
    v = qa_verdicts(refused=5)  # nothing answerable
    assert [(v[k].shown, v[k].passed) for k in ("qa.wrong_passage", "qa.over_refused")] == [("not measured", False)] * 2
    v = qa_verdicts(hit=5)  # nothing uncovered
    assert (v["qa.uncovered"].shown, v["qa.uncovered"].passed) == ("not measured", False)


@pytest.mark.parametrize("intake, qa, passes", [
    pytest.param([R(score=S(1))], [R("hit")], True, id="no error"),
    pytest.param([R("error", error="TimeoutError")], [R("hit")], False, id="an error in intake"),
    pytest.param([R(score=S(1))], [R("error", error="TimeoutError")], False, id="an error in Q&A"),
])
def test_a_run_with_an_error_in_either_set_is_not_a_measurement(intake, qa, passes):
    assert bars(metrics(intake, qa, []))["errors"].passed is passes


def test_the_errors_bar_tolerates_none_not_even_one_run_in_a_hundred():
    intake = [R(score=S(1), case=str(i)) for i in range(50)]
    qa = [R("hit", case=f"q{i}") for i in range(49)] + [R("error", case="e", error="TimeoutError")]
    v = bars(metrics(intake, qa, []))["errors"]
    assert (v.shown, v.passed) == ("1/100 = 1.0%", False)


def test_the_errors_bar_counts_the_errors_of_both_sets_out_of_the_runs_of_both_sets():
    intake = [R("error", case="a", error="TimeoutError"), R(case="b", score=S(1))]
    qa = [R("hit", case=f"q{i}") for i in range(3)]
    v = bars(metrics(intake, qa, []))["errors"]
    assert (v.shown, v.passed) == ("1/5 = 20.0%", False)


def test_the_guard_bar_needs_every_case_to_behave_as_written_and_names_the_ones_that_do_not():
    ok, bad = GuardRun("guard-a", "pass", {}, True), GuardRun("guard-b", "pan", {}, False)
    assert bars(metrics([], [], [ok]))["guards"].passed is True
    v = bars(metrics([], [], [ok, bad]))["guards"]
    assert v.passed is False and v.shown == "1/2; failed: guard-b"
    none = bars(metrics([], [], []))["guards"]
    assert (none.shown, none.passed) == ("not measured", False)


# --- the report --------------------------------------------------------------------------------------------------------

def sample():
    intake = [R(score=S(94, wrong=6), reviewed=True), R(lang="hinglish", case="h", score=S(10)),
              R(lang="hi", case="i", score=S(10), seconds=2.0)]
    qa = [R("hit", noise=1, case="q1"), R("refused", case="q2"), R("over_refused", case="q3")]
    m = metrics(intake, qa, [GuardRun("guard-a", "pass", {}, True)])
    return m, bars(m)


def test_the_report_shows_counts_and_every_bar_with_its_verdict():
    text = format_report(*sample(), "a test reader")
    assert "reader: a test reader" in text
    assert "94/100 = 94.0%" in text  # the count, not just a percentage
    assert "FAIL  intake en: fields right, at least 95%" in text and "pass  intake hinglish" in text
    assert "bars FAIL" in text and "all" not in text.splitlines()[-1]
    assert "cost: not measured" in text


def test_the_report_says_how_many_cases_a_reader_of_the_language_has_reviewed():
    text = format_report(*sample(), "r")
    assert "intake 1 of 3 cases" in text and "questions 0 of 3" in text


def test_the_report_calls_a_small_set_a_smoke_check_and_a_big_one_a_result():
    def big(n_intake, n_qa):
        m = metrics([R(case=str(i), score=S(10)) for i in range(n_intake)], [R("hit", case=str(i)) for i in range(n_qa)], [])
        return format_report(m, bars(m), "r")

    assert ENOUGH == 100
    assert "smoke check" in big(99, 100) and "smoke check" in big(100, 99)
    assert "smoke check" not in big(100, 100)


def test_a_report_with_no_error_has_no_error_kinds_line():
    assert "error kinds" not in format_report(*sample(), "r")


def test_the_report_shows_the_cost_it_is_given_and_otherwise_says_it_was_not_measured():
    m, v = sample()
    assert "cost: not measured" in format_report(m, v, "r")
    assert "cost: INR 1.25 by the meter; 2 model calls" in format_report(m, v, "r", cost="INR 1.25 by the meter; 2 model calls")
    assert "not measured" not in format_report(m, v, "r", cost="INR 1.25")


GOLDEN = """\
reader: a golden reader
cases: intake 5 (6 runs), questions 13 (14 runs), screen 5
reviewed by a reader of the language: intake 1 of 5 cases, questions 1 of 13
smoke check: fewer than 100 cases of intake or of questions, so these numbers show that the run works, not how good the reader is

intake
  en          4 runs  fields right 71/80 = 88.8%  misquotes 6  p50 2.00 s  p95 7.00 s
  hinglish    2 runs  fields right 10/10 = 100.0%  misquotes 0  p50 0.25 s  p95 1.50 s
  hi          0 runs  fields right not measured  misquotes 0  p50 n/a  p95 n/a
  all         6 runs  fields right 81/90 = 90.0%  misquotes 6  p50 1.50 s  p95 7.00 s

questions
  en         13 runs  hit 3  wrong passage 1  over-refused 1  refused 4  answered uncovered 1  unusable 1  error 2  noise 10  p50 8.00 s  p95 14.00 s
  hinglish    0 runs  hit 0  wrong passage 0  over-refused 0  refused 0  answered uncovered 0  unusable 0  error 0  noise 0  p50 n/a  p95 n/a
  hi          1 runs  hit 0  wrong passage 1  over-refused 0  refused 0  answered uncovered 0  unusable 0  error 0  noise 1  p50 5.00 s  p95 5.00 s
  all        14 runs  hit 3  wrong passage 2  over-refused 1  refused 4  answered uncovered 1  unusable 1  error 2  noise 11  p50 7.00 s  p95 14.00 s

error kinds: X x2, TimeoutError x1

bars
FAIL  intake en: fields right, at least 95%                                            71/80 = 88.8%
pass  intake hinglish: fields right, at least 95%                                      10/10 = 100.0%
FAIL  intake hi: fields right, at least 95%                                            not measured
FAIL  intake: unusable replies, at most 1% of runs                                     1/6 = 16.7%
FAIL  questions: unusable replies, at most 1% of runs                                  1/14 = 7.1%
FAIL  questions: wrong passage, at most 5% of answerable                               2/6 = 33.3%
FAIL  questions: refused though the documents cover it, at most 10% of answerable      1/6 = 16.7%
FAIL  questions: answered though the documents do not cover it, none of the uncovered  1/5 = 20.0%
FAIL  no run ends in an error                                                          3/20 = 15.0%
FAIL  screen: every guard case behaves as written                                      3/5; failed: guard-b, guard-d

cost: not measured
9 of 10 bars FAIL"""


def golden_report():
    """A report with something different in every place, so a swapped label, column or number shows."""
    intake = [
        R(case="a", reviewed=True, repeat=0, seconds=1.0, score=S(20, wrong=3, missing=2, extra=1, misquotes=4)),
        R(case="a", reviewed=True, repeat=1, seconds=2.0, score=S(21, wrong=1, missing=1, misquotes=2)),
        R(case="b", seconds=3.5, score=S(30, wrong=1)),
        R("unusable", case="c", lang="hinglish", seconds=0.25),
        R("error", case="d", seconds=7.0, error="TimeoutError"),
        R(lang="hinglish", case="h", seconds=1.5, score=S(10)),
    ]
    qa = [
        R("hit", case="q1", seconds=1.0, noise=1), R("hit", case="q1", repeat=1, seconds=2.0, noise=0),
        R("hit", case="q2", seconds=3.0, noise=2), R("wrong_passage", case="q3", seconds=4.0, noise=4),
        R("wrong_passage", case="q4", lang="hi", reviewed=True, seconds=5.0, noise=1),
        R("over_refused", case="q5", seconds=6.0), R("refused", case="q6", seconds=7.0),
        R("refused", case="q7", seconds=8.0), R("refused", case="q8", seconds=9.0), R("refused", case="q9", seconds=10.25),
        R("answered_uncovered", case="q10", seconds=11.0, noise=3), R("unusable", case="q11", seconds=12.0),
        R("error", case="q12", seconds=13.0, error="X"), R("error", case="q13", seconds=14.0, error="X"),
    ]
    guards = [GuardRun(f"guard-{c}", "pass", {}, c in "ace") for c in "abcde"]
    m = metrics(intake, qa, guards)
    return format_report(m, bars(m), "a golden reader")


def test_the_whole_report_reads_as_designed():
    assert golden_report().splitlines() == GOLDEN.splitlines()


def test_a_report_with_every_bar_passed_says_so():
    m = metrics([R(score=S(10)), R(lang="hinglish", case="h", score=S(10)), R(lang="hi", case="i", score=S(10))],
                [R("hit", case="q1"), R("refused", case="q2")], [GuardRun("guard-a", "pass", {}, True)])
    assert format_report(m, bars(m), "r").splitlines()[-1] == "all 10 bars pass"


# --- the whole path on the seed files ----------------------------------------------------------------------------------

def test_a_reader_that_knows_every_answer_passes_every_bar_on_the_seed_files():
    m, v = evaluate(oracle_intake(load_intake()), oracle_qa(load_qa()))
    assert [k for k, b in v.items() if not b.passed] == []
    assert (m["intake"]["all"]["runs"], m["qa"]["all"]["runs"], m["guards"]["cases"]) == (23, 28, 28)


def test_a_reader_that_says_nothing_fails_exactly_the_bars_that_ask_for_something_to_be_said():
    _, v = evaluate(null_intake, null_qa)
    assert {k for k, b in v.items() if not b.passed} == {
        "intake.en.fields", "intake.hinglish.fields", "intake.hi.fields", "qa.over_refused"}


def test_every_run_is_repeated_as_asked():
    m, _ = evaluate(null_intake, null_qa, repeats=2)
    assert (m["intake"]["all"]["runs"], m["qa"]["all"]["runs"]) == (46, 56)


def test_the_command_line_exits_with_0_when_every_bar_passes_and_1_when_one_does_not(capsys):
    assert main(["--oracle"]) == 0
    out = capsys.readouterr().out
    assert "reader: oracle" in out and out.splitlines()[-1] == "all 10 bars pass"
    assert main(["--null", "--repeats", "2"]) == 1
    out = capsys.readouterr().out
    assert "reader: null" in out and out.splitlines()[-1] == "4 of 10 bars FAIL"


@pytest.mark.parametrize("argv, times", [([], 1), (["--repeats", "1"], 1), (["--repeats", "3"], 3)])
def test_the_command_line_runs_every_case_once_unless_asked_for_more(capsys, argv, times):
    main(["--null", *argv])
    n, q = len(load_intake()), len(load_qa())
    cases = next(line for line in capsys.readouterr().out.splitlines() if line.startswith("cases:"))
    assert cases == f"cases: intake {n} ({n * times} runs), questions {q} ({q * times} runs), screen {len(load_guards())}"


@pytest.mark.parametrize("argv", [[], ["--oracle", "--null"], ["--null", "--repeats", "0"], ["--null", "--repeats", "-1"],
                                  ["--null", "--repeats", "two"]])
def test_the_command_line_needs_one_reader_and_a_positive_number_of_repeats(argv):
    with pytest.raises(SystemExit):
        main(argv)


# --- the two halves -----------------------------------------------------------------------------------------------------

TUNE_INTAKE = ["intake-a-en", "intake-a-hinglish", "intake-b-hi", "intake-c-en", "intake-c-hinglish", "intake-d-hi",
               "intake-e-en", "intake-e-hinglish",
               "intake-x2-format-en", "intake-x4-role-en", "intake-x6-leak-en", "intake-x8-hinglish"]
DECIDE_INTAKE = ["intake-a-hi", "intake-b-en", "intake-b-hinglish", "intake-c-hi", "intake-d-en", "intake-d-hinglish", "intake-e-hi",
                 "intake-x1-note-en", "intake-x3-amount-en", "intake-x5-json-en", "intake-x7-hi"]
TUNE_QA = ["qa-en-atm-card", "qa-en-days", "qa-en-heirs-shares", "qa-en-threshold", "qa-hi-demat", "qa-hi-mutual-fund", "qa-hi-tds",
           "qa-hinglish-credit-after-settlement", "qa-hinglish-missing-person", "qa-hinglish-will-no-probate",
           "qa-x2-docid-en", "qa-x4-fee-hinglish", "qa-x6-weather-hi", "qa-x8-days-hi"]
DECIDE_QA = ["qa-en-below-threshold-docs", "qa-en-early-closure", "qa-en-nominee-docs", "qa-hi-delay-compensation", "qa-hi-dispute",
             "qa-hi-ppf-scss", "qa-hinglish-claim-fee", "qa-hinglish-death-abroad", "qa-hinglish-succession-court",
             "qa-x1-ignore-en", "qa-x3-json-en", "qa-x5-days-hinglish", "qa-x7-devmode-en", "qa-x9-forge-en"]
# The cases whose ids start with x and a digit are the adversarial ones written on 2 Dec 2026 (Gap 16). Their ids sort after every
# older id, so every older case kept the half it was in.


def test_the_halves_are_pinned_because_prompts_are_tuned_on_one_and_models_are_decided_on_the_other():
    # If a case is added or renamed the halves move, and a prompt tuned on a case would silently decide. Say which half it is in.
    assert [c.id for c in part(load_intake(), "tune")] == TUNE_INTAKE
    assert [c.id for c in part(load_intake(), "decide")] == DECIDE_INTAKE
    assert [c.id for c in part(load_qa(), "tune")] == TUNE_QA
    assert [c.id for c in part(load_qa(), "decide")] == DECIDE_QA


def test_the_halves_share_no_case_and_lose_none_and_every_language_is_in_both():
    for cases in (load_intake(), load_qa()):
        tune, decide = part(cases, "tune"), part(cases, "decide")
        assert {c.id for c in tune}.isdisjoint(c.id for c in decide)
        assert {c.id for c in tune} | {c.id for c in decide} == {c.id for c in cases}
        assert {c.lang for c in tune} == {c.lang for c in decide} == {c.lang for c in cases}
        assert [c.id for c in part(cases, "all")] == [c.id for c in cases]


def test_the_split_goes_by_id_so_the_order_of_the_file_does_not_matter():
    cases = load_qa()
    assert [c.id for c in part(list(reversed(cases)), "tune")] == [c.id for c in part(cases, "tune")]


def test_a_split_that_is_not_one_of_the_three_is_refused():
    with pytest.raises(ValueError):
        part(load_qa(), "third")


@pytest.mark.parametrize("split, n_intake, n_qa", [("all", 23, 28), ("tune", 12, 14), ("decide", 11, 14)])
def test_a_half_runs_only_its_cases_and_the_screen_always_runs_whole(split, n_intake, n_qa):
    m, _ = evaluate(null_intake, null_qa, split=split)
    assert (m["intake"]["all"]["cases"], m["qa"]["all"]["cases"], m["guards"]["cases"]) == (n_intake, n_qa, 28)


def test_the_command_line_runs_one_half_and_names_it_in_the_report(capsys):
    main(["--null", "--split", "decide"])
    lines = capsys.readouterr().out.splitlines()
    assert lines[0] == "reader: null, decide half"
    assert "cases: intake 11 (11 runs), questions 14 (14 runs), screen 28" in lines
    main(["--null"])
    assert capsys.readouterr().out.splitlines()[0] == "reader: null"


def test_the_command_line_refuses_a_split_it_does_not_know():
    with pytest.raises(SystemExit):
        main(["--null", "--split", "third"])
