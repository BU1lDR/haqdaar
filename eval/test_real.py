"""The real-model path of the runner: the app's own clients on the gateway, the check that the key is the dev key, and the
cost line. A local stub stands in for the gateway; no test reaches a network. ASCII only."""
import pytest

from app.test_gateway import KEY, USAGE, ok, only_this_machine, make_stub  # noqa: F401  (the last two are fixtures)
from eval.cases import null_intake, null_qa
from eval.run import DEV_CAP_INR, main, real_readers

OFFERED = [("rbi.1", "First passage text.")]


def meter(spent, cap=50000):
    return ok(**{"x-budget-spent-inr": str(spent), "x-budget-cap-inr": str(cap)})


def settings(stub, **more):
    return {"LLM_API_URL": stub.url, "LLM_API_KEY": KEY, **more}


def test_the_dev_keys_budget_is_the_one_the_gateway_reports_for_it():
    assert DEV_CAP_INR == 50000


def test_the_readers_are_the_apps_own_clients_on_the_chosen_model_after_one_call_that_reads_the_meter(make_stub):
    stub = make_stub(meter(10.0), meter(10.5), meter(11.25))
    intake, qa, _ = real_readers("haiku", settings(stub))
    assert len(stub.requests) == 1  # the meter is known only from a reply
    intake("my father died")
    qa("Can a nominee claim?", OFFERED)
    assert all("claude-haiku-4-5" in path for _, path, _, _ in stub.requests)
    assert len(stub.requests) == 3


def test_the_model_asked_for_wins_over_the_model_in_the_settings(make_stub):
    stub = make_stub(meter(10.0))
    real_readers("nova", settings(stub, LLM_MODEL="haiku"))
    assert "nova-2-lite" in stub.requests[0][1]


def test_the_cost_is_what_the_meter_rose_by_since_the_first_call_with_the_calls_and_tokens_counted(make_stub):
    stub = make_stub(meter(10.0), meter(10.5), meter(11.25))
    intake, qa, cost = real_readers("nova", settings(stub))
    intake("my father died")
    qa("Can a nominee claim?", OFFERED)
    text = cost()
    assert text.startswith("INR 1.25 by the gateway's meter; 2 model calls; ")  # the first call is not part of the run
    assert f"tokens in {2 * USAGE['inputTokens']}, out {2 * USAGE['outputTokens']}, " in text
    assert f"cache read {2 * USAGE['cacheReadInputTokens']}, cache write {2 * USAGE['cacheWriteInputTokens']}" in text


def test_a_key_that_is_not_the_dev_key_is_refused_before_anything_is_run_and_the_message_hides_the_secrets(make_stub):
    stub = make_stub(meter(5.0, cap=10000))
    with pytest.raises(SystemExit) as stopped:
        real_readers("nova", settings(stub))
    message = str(stopped.value)
    assert "10000" in message and "50000" in message
    assert KEY not in message and stub.url not in message


def test_a_gateway_that_reports_no_budget_is_refused_too(make_stub):
    stub = make_stub(ok())
    with pytest.raises(SystemExit):
        real_readers("nova", settings(stub))


def test_a_gateway_that_reports_the_cap_but_not_what_is_spent_is_refused_too_for_the_cost_could_not_be_told(make_stub):
    stub = make_stub(ok(**{"x-budget-cap-inr": "50000"}))
    with pytest.raises(SystemExit):
        real_readers("nova", settings(stub))


def test_a_gateway_that_does_not_answer_the_first_call_stops_the_run_naming_the_kind_only(make_stub):
    from app.test_gateway import fail
    stub = make_stub(fail(500, "boom SECRET-BODY"))
    with pytest.raises(SystemExit) as stopped:
        real_readers("nova", settings(stub))
    assert str(stopped.value) == "the gateway did not answer the first call: server (500)"  # the kind and the status, nothing else
    assert "SECRET-BODY" not in str(stopped.value) and KEY not in str(stopped.value)


@pytest.mark.parametrize("environ", [{}, {"LLM_API_URL": "http://127.0.0.1:9"}, {"LLM_API_KEY": KEY}])
def test_without_both_settings_there_is_no_model_to_run(environ):
    with pytest.raises(SystemExit) as stopped:
        real_readers("nova", environ)
    assert "LLM_API_URL" in str(stopped.value) and KEY not in str(stopped.value)


# --- the command line ---------------------------------------------------------------------------------------------------


def fake_real(name):
    assert name == "haiku"
    return null_intake, null_qa, lambda: "INR 2.50 by the test's meter"


def test_a_model_run_prints_the_cost_the_reader_pair_reports_and_names_the_model_and_the_half(capsys):
    assert main(["--model", "haiku", "--split", "tune"], real=fake_real) == 1  # the null readers fail some bars
    lines = capsys.readouterr().out.splitlines()
    assert lines[0] == "reader: haiku, tune half"
    assert "cost: INR 2.50 by the test's meter" in lines


@pytest.mark.parametrize("argv", [["--model", "gpt"], ["--model", "nova", "--oracle"], ["--model", "nova", "--null"]])
def test_a_model_is_one_of_the_two_candidates_and_replaces_the_stand_in_readers(argv):
    with pytest.raises(SystemExit):
        main(argv, real=fake_real)
