"""The .env loader and the entry that calls it. ASCII only. No real .env is ever read: every file here is a temp file and every
environment a plain dict (one test uses the process environment and cleans up after itself)."""
import logging
import os
import re
import traceback
from pathlib import Path

import pytest

from app import serve
from app.env import load_env

ROOT = Path(__file__).resolve().parent.parent
FAKE = "FAKE_SECRET_VALUE_123"  # stands in for a key: it must never show up in an error, a log or a return value


def write(tmp_path, content, name=".env"):
    path = tmp_path / name
    path.write_bytes(content if isinstance(content, bytes) else content.encode("utf-8"))
    return path


def load(tmp_path, content, environ=None):
    env = {} if environ is None else environ
    return load_env(write(tmp_path, content), env), env


def test_each_name_is_set_and_only_the_names_come_back(tmp_path):
    names, env = load(tmp_path, f"A=one\nB={FAKE}\n")
    assert env == {"A": "one", "B": FAKE}
    assert names == ["A", "B"]


def test_a_name_that_is_already_set_wins_even_when_it_is_empty(tmp_path):
    names, env = load(tmp_path, "A=file\nB=file\nC=file\n", {"A": "real", "B": ""})
    assert env == {"A": "real", "B": "", "C": "file"}
    assert names == ["C"]


def test_a_windows_file_reads_clean(tmp_path):
    _, env = load(tmp_path, b"\xef\xbb\xbfA=one\r\nB=two\rC=three\r\n")
    assert env == {"A": "one", "B": "two", "C": "three"}


def test_blank_lines_comments_and_spaces_are_ignored(tmp_path):
    _, env = load(tmp_path, "\n   \n# a comment\n  # an indented one\n A = one \nB=  two  \n\t\n")
    assert env == {"A": "one", "B": "two"}


def test_one_matching_pair_of_quotes_is_removed(tmp_path):
    lines = ['A="one"', "B='two'", 'C="it\'s"', 'D="half', "E='\"x\"'"]
    _, env = load(tmp_path, "\n".join(lines))
    assert env == {"A": "one", "B": "two", "C": "it's", "D": '"half', "E": '"x"'}


def test_a_value_is_taken_as_written(tmp_path):
    lines = [r"A=C:\new\table.json", "B=${A}", "C=abc==", "D=x # y", "E=a=b"]
    _, env = load(tmp_path, "\n".join(lines))
    assert env == {"A": r"C:\new\table.json", "B": "${A}", "C": "abc==", "D": "x # y", "E": "a=b"}


def test_an_empty_value_sets_nothing_and_the_last_line_for_a_name_wins(tmp_path):
    names, env = load(tmp_path, "\n".join(["A=", "B=1", "B=2", "C=1", "C=", 'D=""']))
    assert env == {"B": "2"}
    assert names == ["B"]


def test_a_missing_file_changes_nothing(tmp_path):
    env = {"A": "real"}
    assert load_env(tmp_path / "nope.env", env) == []
    assert env == {"A": "real"}


@pytest.mark.parametrize("bad", [f"export SPEECH_API_KEY={FAKE}", FAKE, f"={FAKE}", f"1BAD={FAKE}", f"A B={FAKE}"])
def test_a_malformed_line_stops_start_up_and_names_only_its_number(tmp_path, bad):
    env = {}
    with pytest.raises(ValueError, match="line 2") as caught:
        load(tmp_path, f"A=ok\n{bad}\n", env)
    assert FAKE not in "".join(traceback.format_exception(caught.value))
    assert env == {}  # the good line before it was not applied either


def test_a_file_that_is_not_utf8_says_so(tmp_path):
    with pytest.raises(ValueError, match="UTF-8") as caught:  # upper case: the codec's own message says utf-8
        load(tmp_path, f"A={FAKE}\n".encode("utf-16"))
    assert not isinstance(caught.value, UnicodeDecodeError)


def test_a_value_is_never_printed_or_logged(tmp_path, capsys, caplog):
    caplog.set_level(logging.DEBUG)
    load(tmp_path, f"SPEECH_API_KEY={FAKE}\n")
    assert capsys.readouterr() == ("", "")
    assert caplog.records == []


def test_the_default_environment_is_the_process_environment(tmp_path, monkeypatch):
    name = "CLAIM_NAVIGATOR_ENV_TEST"
    monkeypatch.setenv(name, "x")
    monkeypatch.delenv(name)  # leaves it unset; the undo at the end removes it again
    assert load_env(write(tmp_path, f"{name}=from-file\n")) == [name]
    assert os.environ[name] == "from-file"


def test_the_example_file_parses_holds_no_secret_and_lists_the_voice_names():
    text = (ROOT / ".env.example").read_text(encoding="utf-8")
    env = {}
    load_env(ROOT / ".env.example", env)
    assert [n for n in env if re.search("KEY|TOKEN|SECRET", n)] == []
    assert "://" not in text
    lines = text.splitlines()
    for name in ("FEATURE_VOICE", "VOICE_LEDGER_PATH", "VOICE_LIMIT_USD", "SPEECH_API_URL", "SPEECH_MODEL", "SPEECH_API_KEY"):
        assert f"{name}=" in lines, name


def test_the_example_file_lists_the_gateway_names_and_no_aws_credential():
    lines = (ROOT / ".env.example").read_text(encoding="utf-8").splitlines()
    for name in ("LLM_API_URL", "LLM_API_KEY", "LLM_MODEL"):
        assert f"{name}=" in lines, name
    assert [line for line in lines if line.startswith("AWS_")] == []  # the app has its own key; an AWS login is never put here


def test_the_example_file_lists_the_key_name_of_the_source_drift_check():
    assert "OLOSTEP_API_KEY=" in (ROOT / ".env.example").read_text(encoding="utf-8").splitlines()


def test_the_example_file_lists_the_switch_of_the_daily_read_and_leaves_it_empty():
    lines = (ROOT / ".env.example").read_text(encoding="utf-8").splitlines()
    assert "OLOSTEP_DAILY_READ=" in lines  # empty: a key alone must never start spending credits


def test_the_example_file_lists_the_per_address_limit_names():
    lines = (ROOT / ".env.example").read_text(encoding="utf-8").splitlines()
    for name in ("MODEL_PER_IP_PER_MIN", "MODEL_PER_IP_PER_DAY", "MODEL_PER_DAY", "MODEL_TRUSTED_PROXY_HOPS", "VOICE_PER_IP_PER_DAY", "VOICE_PER_DAY"):
        assert f"{name}=" in lines, name


def test_the_entry_reads_env_before_it_builds_the_app(monkeypatch):
    calls = []
    monkeypatch.setattr(serve, "load_env", lambda path: calls.append(("load", path)))
    monkeypatch.setattr(serve.llm, "from_env", lambda environ: calls.append(("clients",)) or {"client": "the client"})
    monkeypatch.setattr(serve.watch, "from_env", lambda environ: calls.append(("watch",)) or "the watch")
    monkeypatch.setattr(serve.readcheck, "from_env", lambda environ: calls.append(("checks",)) or "the checks")
    monkeypatch.setattr(serve, "create_app", lambda **kw: calls.append(("build", kw)) or "the app")
    assert serve.build() == "the app"
    assert calls == [("load", ROOT / ".env"), ("clients",), ("watch",), ("checks",),
                     ("build", {"client": "the client", "watch": "the watch", "checks": "the checks"})]
