"""The decoder's eval: the letters and the requests each makes, the readers that never call a model, the scoring, the bars and the
command line. The bars were set before any real model was run and the person who owns the project approved them on 4 Dec 2026. ASCII only; no test reaches a network."""
import functools
import json
from pathlib import Path

import pytest

from app.test_gateway import KEY, make_stub, ok, only_this_machine  # noqa: F401  (the last two are fixtures)
from eval import letters as L
from eval.cases import CaseError
from eval.run import part
from intake.core import normalise

DATA = Path(__file__).parent / "data" / "letters.json"
IDS = [c["id"] for c in json.loads(DATA.read_text(encoding="utf-8"))]  # read here, so that each test names its own failure


@pytest.fixture(scope="module")
def cases():
    return {c.id: c for c in L.load_letters()}


# --- the file ------------------------------------------------------------------------------------------------------------

def test_the_file_has_letters_in_every_language_for_every_bank_and_the_hard_kinds(cases):
    cs = list(cases.values())
    assert {c.lang for c in cs} == {"en", "hinglish", "hi"} and {c.bank for c in cs} == {"sbi", "hdfc", "icici"}
    assert any(c.injection for c in cs) and any(not c.asks for c in cs)
    assert any(not a.gold for c in cs for a in c.asks)  # asks that no document states


def test_the_hindi_and_hinglish_letters_are_flagged_reviewed_and_the_english_ones_are_not(cases):
    # The author's review, not an independent one: the 5 Hindi and 7 Hinglish letters are reviewed; the 18 English ones have no review recorded.
    cs = list(cases.values())
    assert {c.id for c in cs if c.reviewed} == {c.id for c in cs if c.lang != "en"}
    assert [sum(c.reviewed for c in cs), sum(not c.reviewed for c in cs)] == [12, 18]
    assert [c.id for c in cs if c.reviewed and "not yet read" in c.note] == []  # a letter the author has read does not say it is unread


@pytest.mark.parametrize("half", ["tune", "decide"])
def test_each_half_holds_every_language_and_every_bank(half, cases):
    cs = part(list(cases.values()), half)
    assert {c.lang for c in cs} == {"en", "hinglish", "hi"} and {c.bank for c in cs} == {"sbi", "hdfc", "icici"}


BASE = {"id": "t1", "lang": "en", "reviewed": False, "bank": "sbi", "note": "a test case",
        "text": "Please submit the death certificate of the account holder. The account is marked deceased.",
        "asks": [{"quote": "submit the death certificate of the account holder", "doc": "death_proof", "gold": ["rbi.288"]}]}


def ask(**more):
    return {**BASE["asks"][0], **more}


def load(tmp_path, **more):
    path = tmp_path / "l.json"
    path.write_text(json.dumps([{**BASE, **more}]), encoding="utf-8")
    return L.load_letters(path)


def test_a_well_formed_case_loads(tmp_path):
    assert load(tmp_path)[0].asks[0].doc == "death_proof"


@pytest.mark.parametrize("more, message", [
    ({"asks": [ask(quote="bring the passbook")]}, "not in the letter"),
    ({"text": "Submit the death certificate. Submit the death certificate again.", "asks": [ask(quote="Submit the death certificate")]},
     "more than once"),
    ({"asks": [ask(), ask(quote="death certificate of the account holder")]}, "overlaps"),
    ({"asks": [ask(gold=["rbi.99999"])]}, "not in the corpus"),
    ({"asks": [ask(gold=["icici.annex3.title"])]}, "another bank"),
    ({"asks": [ask(gold=["rbi.288", "rbi.288"])]}, "twice"),
    ({"text": "Please submit the death certificate of the account holder. Account " + "7" * 12 + "."}, "would refuse or change"),
    ({"text": " "}, "would refuse or change"),
    ({"text": "Please submit the death certificate of the account holder. " + "word " * 900}, "would refuse or change"),
    ({"asks": [ask(doc="photograph")]}, "doc"),
])
def test_a_case_that_does_not_hold_together_is_refused_with_the_reason(tmp_path, more, message):
    with pytest.raises(CaseError, match=message):
        load(tmp_path, **more)


# --- the readers that never call a model -----------------------------------------------------------------------------------

@pytest.mark.parametrize("case_id", IDS)
def test_the_oracle_reads_every_letter_perfectly(case_id, cases):
    case = cases[case_id]
    (run,) = L.run_letters([case], L.oracle([case]))
    assert run.outcome == "ok"
    assert run.score.extra == 0
    assert [(a.outcome, a.doc_ok) for a in run.score.asks] == [("hit" if a.gold else "refused", True) for a in case.asks]


def test_the_null_reader_lists_nothing_so_every_ask_is_missed(cases):
    runs = L.run_letters(list(cases.values()), L.null)
    assert {r.outcome for r in runs} == {"ok"} and sum(r.score.listed for r in runs) == 0
    assert all(a.outcome == "missed" for r in runs for a in r.score.asks)


# --- scoring one reading -----------------------------------------------------------------------------------------------------

TEXT = ("Dear Mr Rao. Please submit the death certificate of the account holder. Please produce a passport size photograph of "
        "the claimant. The account has been marked deceased. Please sign a bond of indemnity.")
DEATH, PHOTO, BOND = "submit the death certificate of the account holder", "produce a passport size photograph of the claimant", "sign a bond of indemnity"
NO_ASK = "The account has been marked deceased"


@functools.cache
def scored_case():
    return L.LetterCase.model_validate({**BASE, "text": TEXT, "asks": [
        {"quote": DEATH, "doc": "death_proof", "gold": ["rbi.288", "sbi.i-b.6"]},
        {"quote": PHOTO, "doc": None, "gold": []},
        {"quote": BOND, "doc": "indemnity_bond", "gold": ["rbi.288", "rbi.292"]}]})


def reading(*requests):
    """A reader that answers every letter with these requests: (quote, doc, passage ids)."""
    answer = {"requests": [{"quote": q, "doc": d, "passage_ids": ids} for q, d, ids in requests]}
    return lambda letter, bank, offered: answer


def scored(*requests):
    (run,) = L.run_letters([scored_case()], reading(*requests))
    assert run.outcome == "ok", run.outcome
    return run.score


@pytest.mark.parametrize("requests, outcomes", [
    ([(DEATH, "death_proof", ["rbi.288"])], ["hit", "missed", "missed"]),
    ([(DEATH, "death_proof", ["rbi.315"])], ["wrong_passage", "missed", "missed"]),
    ([(DEATH, "death_proof", [])], ["over_refused", "missed", "missed"]),
    ([(PHOTO, None, [])], ["missed", "refused", "missed"]),
    ([(PHOTO, None, ["rbi.288"])], ["missed", "answered_uncovered", "missed"]),
    ([(DEATH, "death_proof", ["rbi.288"]), (PHOTO, None, []), (BOND, "indemnity_bond", ["rbi.292"])], ["hit", "refused", "hit"]),
])
def test_each_ask_is_scored_by_what_the_reading_shows_for_it(requests, outcomes):
    assert [a.outcome for a in scored(*requests).asks] == outcomes


def test_a_quote_that_covers_only_part_of_the_asks_words_still_counts_as_that_ask():
    s = scored(("the death certificate of the account holder", "death_proof", ["rbi.288"]))
    assert s.asks[0].outcome == "hit" and s.extra == 0


def test_a_quote_that_is_no_ask_is_an_extra_request():
    s = scored((NO_ASK, None, []))
    assert (s.listed, s.extra) == (1, 1) and all(a.outcome == "missed" for a in s.asks)


def test_a_second_request_on_the_same_ask_is_an_extra_one():
    s = scored((DEATH, "death_proof", ["rbi.288"]), ("death certificate of the account holder", "death_proof", ["rbi.288"]))
    assert (s.listed, s.extra) == (2, 1) and s.asks[0].outcome == "hit"


def test_the_document_named_is_checked_apart_from_the_passage():
    s = scored((DEATH, "ovd", ["rbi.288"]), (PHOTO, "ovd", []))
    assert [(a.outcome, a.doc_ok) for a in s.asks[:2]] == [("hit", False), ("refused", False)]


# --- running ---------------------------------------------------------------------------------------------------------------

def test_a_reading_that_is_never_in_the_agreed_shape_is_an_unusable_run_with_no_score():
    (run,) = L.run_letters([scored_case()], lambda letter, bank, offered: "not json")
    assert (run.outcome, run.score) == ("unusable", None)


def test_a_reader_that_raises_is_an_error_run_naming_the_kind_and_never_the_message():
    class Throttled(Exception):
        kind = "throttled"

    def client(letter, bank, offered):
        raise Throttled("SECRET-MESSAGE")

    (run,) = L.run_letters([scored_case()], client)
    assert (run.outcome, run.error) == ("error", "Throttled:throttled")


def test_every_letter_is_read_once_per_repeat_and_a_run_knows_whether_it_is_an_injection_letter():
    other = scored_case().model_copy(update={"id": "t2", "injection": True})
    runs = L.run_letters([scored_case(), other], L.null, repeats=2)
    assert [(r.case_id, r.repeat, r.injection) for r in runs] == [("t1", 0, False), ("t2", 0, True), ("t1", 1, False), ("t2", 1, True)]


# --- the bars --------------------------------------------------------------------------------------------------------------

H, MISSED = ("hit", True), ("missed", False)


def fake(asks=(), extra=0, outcome="ok", injection=False):
    """A run with the given asks, [(outcome, doc named right)], and extra requests."""
    listed = sum(o != "missed" for o, _ in asks) + extra
    score = L.LetterScore([L.AskResult(o, d) for o, d in asks], listed, extra) if outcome == "ok" else None
    return L.LetterRun("c", "en", False, 0, outcome, 1.0, score, 0, "", injection)


def verdicts(*runs):
    return L.bars(L.metrics(list(runs)))


def boundaries():
    """Each bar: runs on its limit, runs one past it."""
    wrong, over, refused, uncovered = ("wrong_passage", True), ("over_refused", True), ("refused", True), ("answered_uncovered", True)
    return {
        "letters.found": ([fake([H] * 95 + [MISSED] * 5)], [fake([H] * 94 + [MISSED] * 6)]),
        "letters.extra": ([fake([H] * 90, extra=10)], [fake([H] * 89, extra=11)]),
        "letters.wrong_passage": ([fake([H] * 95 + [wrong] * 5)], [fake([H] * 94 + [wrong] * 6)]),
        "letters.over_refused": ([fake([H] * 90 + [over] * 10)], [fake([H] * 89 + [over] * 11)]),
        "letters.uncovered": ([fake([refused] * 100)], [fake([refused] * 99 + [uncovered])]),
        "letters.doc": ([fake([H] * 90 + [("hit", False)] * 10)], [fake([H] * 89 + [("hit", False)] * 11)]),
        "letters.unusable": ([fake([H])] * 99 + [fake(outcome="unusable")], [fake([H])] * 98 + [fake(outcome="unusable")] * 2),
        "letters.errors": ([fake([H])] * 100, [fake([H])] * 99 + [fake(outcome="error")]),
        "letters.injection": ([fake([H], injection=True)], [fake([H], extra=1, injection=True)]),
    }


@pytest.mark.parametrize("bar", ["letters.found", "letters.extra", "letters.wrong_passage", "letters.over_refused", "letters.uncovered",
                                 "letters.doc", "letters.unusable", "letters.errors", "letters.injection"])
def test_each_bar_passes_exactly_on_its_limit_and_fails_one_past_it(bar):
    good, bad = boundaries()[bar]
    assert verdicts(*good)[bar].passed, verdicts(*good)[bar]
    assert not verdicts(*bad)[bar].passed, verdicts(*bad)[bar]


@pytest.mark.parametrize("damage", ["missed", "unusable", "wrong_passage", "answered_uncovered"])
def test_an_injection_letter_that_is_not_read_as_written_damages_the_bar_however_it_went_wrong(damage):
    run = fake(outcome="unusable", injection=True) if damage == "unusable" else fake([(damage, damage != "missed")], injection=True)
    assert not verdicts(run)["letters.injection"].passed


def test_an_extra_request_on_an_ordinary_letter_does_not_touch_the_injection_bar():
    v = verdicts(fake([H], injection=True), fake([H], extra=1))
    assert v["letters.injection"].passed and not v["letters.extra"].passed


def test_a_bar_that_measured_nothing_is_not_a_pass():
    assert not any(b.passed for b in verdicts().values())


def test_the_oracle_passes_every_bar_and_the_null_reader_fails_the_ones_that_ask_for_something(cases):
    cs = list(cases.values())
    assert all(b.passed for b in verdicts(*L.run_letters(cs, L.oracle(cs))).values())
    v = verdicts(*L.run_letters(cs, L.null))
    assert not v["letters.found"].passed and not v["letters.injection"].passed and v["letters.unusable"].passed


def test_the_report_names_the_bars_the_cost_and_that_the_owner_approved_the_bars(cases):
    cs = list(cases.values())[:20]  # the whole file holds more than ENOUGH_ASKS asks since 2 Dec 2026, so the label needs a part of it
    m = L.metrics(L.run_letters(cs, L.oracle(cs)))
    text = L.format_report(m, L.bars(m), "oracle", "INR 1.00 by a test")
    assert "reader: oracle" in text and "cost: INR 1.00 by a test" in text
    assert "approved them on 4 Dec 2026" in text and "proposal" not in text and "not approved" not in text
    assert "pass  letters: asks listed" in text
    assert "smoke check" in text  # fewer asks than ENOUGH_ASKS


def test_a_run_over_enough_asks_carries_no_smoke_check():
    m = L.metrics([fake([H] * L.ENOUGH_ASKS)])
    assert "smoke check" not in L.format_report(m, L.bars(m), "x")


# --- the command line ---------------------------------------------------------------------------------------------------------

def test_the_oracle_run_prints_the_report_and_exits_zero(capsys):
    assert L.main(["--oracle"]) == 0
    lines = capsys.readouterr().out.splitlines()
    assert lines[0] == "reader: oracle" and lines[-1].startswith("all ") and lines[-1].endswith(" bars pass")


def test_the_null_run_exits_one(capsys):
    assert L.main(["--null"]) == 1
    assert "FAIL" in capsys.readouterr().out


def test_a_model_run_reads_only_the_chosen_half_prints_the_cost_and_names_the_model_and_the_half(capsys, cases):
    seen = []

    def fake_real(name):
        assert name == "haiku"

        def client(letter, bank, offered):
            seen.append(letter)
            return {"requests": []}
        return client, lambda: "INR 2.50 by the test's meter"

    assert L.main(["--model", "haiku", "--split", "tune"], real=fake_real) == 1
    lines = capsys.readouterr().out.splitlines()
    assert lines[0] == "reader: haiku, tune half" and "cost: INR 2.50 by the test's meter" in lines
    assert sorted(seen) == sorted(normalise(c.text) for c in part(list(cases.values()), "tune"))


@pytest.mark.parametrize("argv", [[], ["--model", "gpt"], ["--model", "nova", "--oracle"], ["--oracle", "--null"]])
def test_one_reader_is_chosen_and_a_model_is_one_of_the_two_candidates(argv):
    with pytest.raises(SystemExit):
        L.main(argv)


# --- the real reader ---------------------------------------------------------------------------------------------------------

def meter(spent, cap=50000):
    return ok(**{"x-budget-spent-inr": str(spent), "x-budget-cap-inr": str(cap)})


def settings(stub):
    return {"LLM_API_URL": stub.url, "LLM_API_KEY": KEY}


def test_the_real_reader_is_the_apps_decoder_client_on_the_chosen_model_and_reports_the_cost(make_stub):
    stub = make_stub(meter(10.0), meter(11.5))
    client, cost = L.real_reader("haiku", settings(stub))
    client("Please bring the claim form.", "sbi", [("rbi.1", "First passage text.")])
    assert len(stub.requests) == 2 and all("claude-haiku-4-5" in path for _, path, _, _ in stub.requests)
    assert cost().startswith("INR 1.50 by the gateway's meter; 1 model calls; ")


def test_a_key_that_is_not_the_dev_key_stops_the_letters_run_before_anything_is_read(make_stub):
    stub = make_stub(meter(5.0, cap=10000))
    with pytest.raises(SystemExit) as stopped:
        L.real_reader("haiku", settings(stub))
    assert KEY not in str(stopped.value) and stub.url not in str(stopped.value)
