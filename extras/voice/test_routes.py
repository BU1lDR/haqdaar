"""The two voice endpoints, driven through a real FastAPI app with an in-process client and fake transcribers."""
import asyncio
import builtins
import io
import json
import logging
import os
import time
from contextlib import ExitStack
from dataclasses import replace

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.requests import Request

from extras.voice.audio import MAX_BYTES, AudioError
from extras.voice.config import VoiceConfig
from extras.voice.ledger import Ledger
from extras.voice.routes import ERRORS, clean, make_router, read_body
from extras.voice.transcribe import BudgetExhausted, FakeTranscriber

URL = "/api/voice/transcribe"
STATUS = "/api/voice/status"
OK = {"X-Consent": "1", "Content-Type": "audio/wav"}
CONTRACT = {  # error code -> HTTP status, as agreed with the core session
    "bad_request": 400, "consent_required": 403, "bad_audio": 400, "too_long": 413,
    "too_large": 413, "rate_limited": 429, "voice_off": 503, "upstream_error": 502,
}
AUDIO = b"AUDIO-MARKER-7"  # distinctive bytes used as sound samples, to look for in logs
TEXT = "TRANSCRIPT-MARKER-9"  # distinctive transcript text, to look for in logs


class Spy(FakeTranscriber):
    """Remembers every call, and what the ledger file said at the moment of each call."""

    def __init__(self, *args, spent_file=None, **kwargs):
        super().__init__(*args, **kwargs)
        self.calls, self.spent_file, self.spent_at_call = [], spent_file, []

    def transcribe(self, wav, lang):
        self.calls.append((wav, lang))
        if self.spent_file is not None:
            self.spent_at_call.append(spent(self.spent_file))
        return super().transcribe(wav, lang)


class Slow(FakeTranscriber):
    def transcribe(self, wav, lang):
        time.sleep(0.6)
        return super().transcribe(wav, lang)


def spent(path):
    try:
        return json.loads(path.read_text())["spent_micro"]
    except FileNotFoundError:
        return None


def post(client, body, *, headers=OK, params=None):
    return client.post(URL, content=body, headers=headers, params=params)


def forwarded(ip):
    return {**OK, "X-Forwarded-For": ip}


def assert_error(response, code):
    assert response.status_code == CONTRACT[code]
    body = response.json()
    assert set(body) == {"error"} and set(body["error"]) == {"code", "message"}
    assert body["error"]["code"] == code
    assert isinstance(body["error"]["message"], str) and body["error"]["message"]
    assert response.headers["cache-control"] == "no-store"


def stream_upload(client, headers, params=None, pieces=8):
    """Post `pieces` pieces of 1 MB through the real ASGI interface and count how many of them the route pulled in."""
    pulled = []

    async def body():
        for _ in range(pieces):
            pulled.append(1)
            yield b"\x00" * 1_000_000

    async def send():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=client.app), base_url="http://test") as sender:
            return await sender.post(URL, content=body(), headers=headers, params=params)

    return asyncio.run(send()), len(pulled)


@pytest.fixture
def ledger_file(tmp_path):
    return tmp_path / "ledger.json"


@pytest.fixture
def make_client(ledger_file):
    with ExitStack() as stack:
        def make(transcriber=None, **changes):
            cfg = replace(VoiceConfig(ledger_file), **changes)
            app = FastAPI()
            app.include_router(make_router(cfg, FakeTranscriber() if transcriber is None else transcriber))
            return stack.enter_context(TestClient(app)), cfg

        yield make


# --- the error table ---

def test_the_error_table_matches_the_contract():
    assert {code: status for code, (status, _) in ERRORS.items()} == CONTRACT
    messages = [message for _, message in ERRORS.values()]
    assert all(isinstance(m, str) and m for m in messages) and len(set(messages)) == len(messages)


# --- status ---

def test_status_is_enabled_while_the_ledger_has_room(make_client):
    client, _ = make_client()
    r = client.get(STATUS)
    assert r.status_code == 200
    assert r.json() == {"enabled": True}  # nothing about the ledger
    assert r.headers["cache-control"] == "no-store"


def test_status_is_disabled_once_the_ledger_is_switched_off(make_client):
    client, cfg = make_client()
    Ledger(cfg.ledger_path, cfg.limit_micro).switch_off()
    assert client.get(STATUS).json() == {"enabled": False}


def test_status_is_disabled_when_the_ledger_file_is_unreadable(make_client, ledger_file):
    client, _ = make_client()
    ledger_file.write_text("not json")
    assert client.get(STATUS).json() == {"enabled": False}


@pytest.mark.parametrize("limit, enabled", [(2999, False), (3000, True)])
def test_status_needs_room_for_one_full_length_clip(make_client, limit, enabled):
    client, _ = make_client(limit_micro=limit)
    assert client.get(STATUS).json() == {"enabled": enabled}


def test_status_is_rate_limited(make_client):
    client, _ = make_client(status_per_min=2)
    assert [client.get(STATUS).status_code for _ in range(2)] == [200, 200]
    r = client.get(STATUS)
    assert_error(r, "rate_limited")
    assert int(r.headers["retry-after"]) >= 1


def test_status_calls_do_not_use_up_the_transcribe_limit(make_client, make_wav):
    client, _ = make_client(per_ip_per_min=1)
    assert [client.get(STATUS).status_code for _ in range(3)] == [200] * 3
    assert post(client, make_wav()).status_code == 200


def test_status_limits_each_forwarded_client_separately_when_a_proxy_is_trusted(make_client):
    client, _ = make_client(status_per_min=1, trusted_hops=1)
    assert client.get(STATUS, headers=forwarded("203.0.113.1")).status_code == 200
    assert client.get(STATUS, headers=forwarded("203.0.113.2")).status_code == 200
    assert_error(client.get(STATUS, headers=forwarded("203.0.113.1")), "rate_limited")


# --- success ---

def test_success_returns_the_transcript_length_and_language(make_client, make_wav):
    client, _ = make_client(transcriber=FakeTranscriber("namaste duniya"))
    r = post(client, make_wav(seconds=2.0))
    assert r.status_code == 200
    assert r.json() == {"transcript": "namaste duniya", "seconds": 2.0, "lang": "hi"}
    assert r.headers["cache-control"] == "no-store"


def test_the_transcriber_gets_the_uploaded_audio_unchanged_and_the_language(make_client, make_wav):
    wav, spy = make_wav(seconds=1.5), Spy()
    client, _ = make_client(transcriber=spy)
    post(client, wav, params={"lang": "en"})
    assert spy.calls == [(wav, "en")]


def test_english_and_24k_audio_are_accepted_and_the_length_is_rounded(make_client, make_wav):
    client, _ = make_client()
    r = post(client, make_wav(seconds=0.3333), params={"lang": "en"})
    assert r.json()["lang"] == "en" and r.json()["seconds"] == 0.33
    assert post(client, make_wav(rate=24000)).status_code == 200


def test_exactly_sixty_seconds_is_accepted(make_client, make_wav):
    client, _ = make_client()
    assert post(client, make_wav(seconds=60)).status_code == 200


def test_silence_is_a_successful_empty_transcript(make_client, make_wav):
    client, _ = make_client(transcriber=FakeTranscriber(""))
    r = post(client, make_wav())
    assert r.status_code == 200 and r.json()["transcript"] == ""


def test_the_returned_transcript_is_cleaned(make_client, make_wav):
    client, _ = make_client(transcriber=FakeTranscriber("papa\x00 guzar\n gaye"))
    assert post(client, make_wav()).json()["transcript"] == "papa guzar gaye"


@pytest.mark.parametrize("raw, cleaned", [
    ("a\x00b", "a b"),  # C0 control
    ("a\x7fb", "a b"),  # DEL
    ("a\x85b", "a b"),  # C1 control (also whitespace to str.split)
    ("a\x80b", "a b"),  # first C1 control: not whitespace, so only the pattern removes it
    ("a\x9fb", "a b"),  # last C1 control
    ("a\x1b[31mb", "a [31mb"),
    ("a \n\t b", "a b"),
    (" \x00\n\t ", ""),
    ("नमस्ते  दुनिया", "नमस्ते दुनिया"),
    ("क्‍ष", "क्‍ष"),  # a joiner (category Cf) is part of Devanagari, so it stays
])
def test_clean_makes_one_line_of_plain_text(raw, cleaned):
    assert clean(raw) == cleaned


# --- the ledger ---

@pytest.mark.parametrize("seconds, booked", [(1.0, 500), (10.0, 500), (10.5, 550), (20.0, 1000), (60.0, 3000)])
def test_the_worst_case_cost_is_booked_before_the_call(make_client, make_wav, ledger_file, seconds, booked):
    spy = Spy(spent_file=ledger_file)
    client, _ = make_client(transcriber=spy)
    assert post(client, make_wav(seconds=seconds)).status_code == 200
    assert spy.spent_at_call == [booked]
    assert spent(ledger_file) == booked


def test_a_clip_that_would_cross_the_limit_is_refused_and_not_transcribed(make_client, make_wav):
    spy = Spy()
    client, _ = make_client(transcriber=spy, limit_micro=999)  # each short clip books 500
    assert post(client, make_wav()).status_code == 200
    assert_error(post(client, make_wav()), "voice_off")
    assert len(spy.calls) == 1


def test_an_unreadable_ledger_refuses_and_nothing_is_transcribed(make_client, make_wav, ledger_file):
    ledger_file.write_text("{broken")
    spy = Spy()
    client, _ = make_client(transcriber=spy)
    assert_error(post(client, make_wav()), "voice_off")
    assert spy.calls == []


def test_an_unwritable_ledger_refuses_and_nothing_is_transcribed(make_client, make_wav, tmp_path):
    spy = Spy()
    client, _ = make_client(transcriber=spy, ledger_path=tmp_path / "missing_dir" / "ledger.json")
    assert_error(post(client, make_wav()), "voice_off")
    assert spy.calls == []


# --- request checks: nothing is booked or transcribed ---

def test_without_consent_nothing_is_booked_or_transcribed(make_client, make_wav, ledger_file):
    spy = Spy()
    client, _ = make_client(transcriber=spy)
    assert_error(post(client, make_wav(), headers={"Content-Type": "audio/wav"}), "consent_required")
    assert spy.calls == [] and not ledger_file.exists()


@pytest.mark.parametrize("value", ["0", "yes", "true", "11", "", "1 1"])
def test_only_the_exact_consent_value_counts(make_client, make_wav, value):
    client, _ = make_client()
    r = post(client, make_wav(), headers={"X-Consent": value, "Content-Type": "audio/wav"})
    assert_error(r, "consent_required")


@pytest.mark.parametrize("params", [
    {"lang": "fr"}, {"lang": "ta"}, {"lang": ""}, {"lang": "HI"}, {"lang": "hi", "x": "1"}, {"x": "1"},
    {"x": "hi"}, {"language": "en"},  # a known language under another name
    [("lang", "hi"), ("lang", "en")],
])
def test_only_one_known_lang_and_no_other_parameter_is_accepted(make_client, make_wav, ledger_file, params):
    spy = Spy()
    client, _ = make_client(transcriber=spy)
    assert_error(post(client, make_wav(), params=params), "bad_request")
    assert spy.calls == [] and not ledger_file.exists()


@pytest.mark.parametrize("content_type", [
    "text/plain", "audio/mpeg", "application/octet-stream", "audio/wavx", "audio/x-wav", "text/plain; audio/wav", None,
])
def test_only_audio_wav_is_accepted_as_the_type(make_client, make_wav, ledger_file, content_type):
    spy = Spy()
    client, _ = make_client(transcriber=spy)
    headers = {"X-Consent": "1", **({"Content-Type": content_type} if content_type else {})}
    assert_error(post(client, make_wav(), headers=headers), "bad_audio")
    assert spy.calls == [] and not ledger_file.exists()


@pytest.mark.parametrize("content_type", [
    "audio/wav; codecs=1", "audio/wav ; codecs=1", " audio/wav", "audio/wav ", "AUDIO/WAV", "Audio/Wav;x=y",
])
def test_the_media_type_is_compared_without_parameters_case_or_surrounding_spaces(make_client, make_wav, content_type):
    client, _ = make_client()
    assert post(client, make_wav(), headers={"X-Consent": "1", "Content-Type": content_type}).status_code == 200


@pytest.mark.parametrize("headers, params, body, code", [
    ({"Content-Type": "audio/wav"}, {"lang": "xx"}, b"junk", "consent_required"),
    ({"Content-Type": "audio/wav"}, None, b"\x00" * (MAX_BYTES + 1), "consent_required"),
    ({"X-Consent": "1", "Content-Type": "text/plain"}, {"lang": "xx"}, b"junk", "bad_request"),
    ({"X-Consent": "1", "Content-Type": "text/plain"}, None, b"\x00" * (MAX_BYTES + 1), "bad_audio"),
], ids=["no consent, bad lang", "no consent, too large", "bad lang, bad type", "bad type, too large"])
def test_when_several_checks_fail_the_first_one_in_the_documented_order_answers(make_client, headers, params, body, code):
    client, _ = make_client()
    assert_error(client.post(URL, content=body, headers=headers, params=params), code)


@pytest.mark.parametrize("headers, params, code", [
    ({"Content-Type": "audio/wav"}, None, "consent_required"),
    (OK, {"lang": "xx"}, "bad_request"),
    ({"X-Consent": "1", "Content-Type": "text/plain"}, None, "bad_audio"),
], ids=["no consent", "bad lang", "bad type"])
def test_the_upload_is_not_read_at_all_until_the_headers_are_accepted(make_client, headers, params, code):
    client, _ = make_client()
    response, pulled = stream_upload(client, headers, params)
    assert_error(response, code)
    assert pulled == 0


@pytest.mark.parametrize("make", [
    lambda w: b"",
    lambda w: b"hello world" * 10,
    lambda w: w(channels=2),
    lambda w: w(riff_size=999),
], ids=["empty", "not a wav", "stereo", "forged length"])
def test_unusable_audio_is_refused_without_booking_or_transcribing(make_client, make_wav, ledger_file, make):
    spy = Spy()
    client, _ = make_client(transcriber=spy)
    assert_error(post(client, make(make_wav)), "bad_audio")
    assert spy.calls == [] and not ledger_file.exists()


def test_a_recording_over_sixty_seconds_is_too_long(make_client, make_wav, ledger_file):
    spy = Spy()
    client, _ = make_client(transcriber=spy)
    assert_error(post(client, make_wav(seconds=61)), "too_long")
    assert spy.calls == [] and not ledger_file.exists()


def test_a_body_over_three_megabytes_is_too_large(make_client, ledger_file):
    spy = Spy()
    client, _ = make_client(transcriber=spy)
    assert_error(post(client, b"\x00" * (MAX_BYTES + 1)), "too_large")
    assert spy.calls == [] and not ledger_file.exists()


def test_exactly_three_megabytes_is_not_too_large(make_client):
    client, _ = make_client()
    assert_error(post(client, b"\x00" * MAX_BYTES), "bad_audio")  # right size, not a WAV


# --- reading the body ---

def chunked(*chunks):
    messages = iter([{"type": "http.request", "body": c, "more_body": i < len(chunks) - 1} for i, c in enumerate(chunks)])

    async def receive():
        return next(messages)

    return Request({"type": "http", "headers": []}, receive)


def endless(chunk, seen):
    async def receive():
        seen.append(1)
        return {"type": "http.request", "body": chunk, "more_body": True}

    return Request({"type": "http", "headers": []}, receive)


def test_read_body_joins_the_chunks():
    assert asyncio.run(read_body(chunked(b"ab", b"cd", b"e"), 10)) == b"abcde"


def test_read_body_stops_reading_once_the_limit_is_passed():
    seen = []
    with pytest.raises(AudioError) as caught:
        asyncio.run(read_body(endless(b"x" * 1_000_000, seen), MAX_BYTES))
    assert caught.value.code == "too_large"
    assert len(seen) == 4  # three chunks fit exactly; the fourth crosses the limit and the reading stops


def test_read_body_accepts_exactly_the_limit_and_refuses_one_byte_more():
    assert asyncio.run(read_body(chunked(b"x" * 10), 10)) == b"x" * 10
    with pytest.raises(AudioError) as caught:
        asyncio.run(read_body(chunked(b"x" * 11), 10))
    assert caught.value.code == "too_large"


def test_the_route_stops_reading_the_upload_once_the_cap_is_passed(make_client):
    client, _ = make_client()
    response, pulled = stream_upload(client, OK)
    assert_error(response, "too_large")
    assert pulled == 4  # of eight 1 MB pieces: three fit, the fourth crosses 3,000,000 bytes and the reading stops


# --- rate limits ---

def test_a_client_over_its_per_minute_limit_gets_429_with_retry_after(make_client, make_wav, ledger_file):
    spy = Spy()
    client, _ = make_client(transcriber=spy, per_ip_per_min=2)
    assert [post(client, make_wav()).status_code for _ in range(2)] == [200, 200]
    r = post(client, make_wav())
    assert_error(r, "rate_limited")
    assert 1 <= int(r.headers["retry-after"]) <= 60
    assert len(spy.calls) == 2 and spent(ledger_file) == 1000  # the refused request booked nothing


def test_the_per_client_limit_counts_every_request_even_invalid_ones(make_client, make_wav):
    client, _ = make_client(per_ip_per_min=2)
    for _ in range(2):
        assert_error(post(client, make_wav(), headers={"Content-Type": "audio/wav"}), "consent_required")
    assert_error(post(client, make_wav()), "rate_limited")


def test_each_forwarded_client_has_its_own_limit_when_a_proxy_is_trusted(make_client, make_wav):
    client, _ = make_client(per_ip_per_min=1, trusted_hops=1)
    assert post(client, make_wav(), headers=forwarded("203.0.113.1")).status_code == 200
    assert post(client, make_wav(), headers=forwarded("203.0.113.2")).status_code == 200
    assert_error(post(client, make_wav(), headers=forwarded("203.0.113.1")), "rate_limited")


def test_a_forged_forwarding_header_buys_no_fresh_limit_without_a_trusted_proxy(make_client, make_wav):
    client, _ = make_client(per_ip_per_min=1)
    assert post(client, make_wav(), headers=forwarded("203.0.113.1")).status_code == 200
    assert_error(post(client, make_wav(), headers=forwarded("203.0.113.2")), "rate_limited")


def test_the_global_limit_applies_across_clients(make_client, make_wav):
    client, _ = make_client(global_per_min=2, trusted_hops=1)
    assert post(client, make_wav(), headers=forwarded("203.0.113.1")).status_code == 200
    assert post(client, make_wav(), headers=forwarded("203.0.113.2")).status_code == 200
    refused = post(client, make_wav(), headers=forwarded("203.0.113.3"))
    assert_error(refused, "rate_limited")
    assert 1 <= int(refused.headers["retry-after"]) <= 60


def test_requests_that_fail_validation_do_not_use_up_the_global_limit(make_client, make_wav):
    client, _ = make_client(global_per_min=1, per_ip_per_min=100)
    for _ in range(3):
        assert_error(post(client, b"junk"), "bad_audio")
    assert post(client, make_wav()).status_code == 200


def test_a_globally_refused_request_books_and_transcribes_nothing(make_client, make_wav, ledger_file):
    spy = Spy()
    client, _ = make_client(transcriber=spy, global_per_min=1, per_ip_per_min=100)
    assert post(client, make_wav()).status_code == 200
    assert_error(post(client, make_wav()), "rate_limited")
    assert len(spy.calls) == 1 and spent(ledger_file) == 500


# --- the transcriber misbehaving ---

def test_a_slow_call_times_out_and_the_booking_stands(make_client, make_wav, ledger_file):
    client, _ = make_client(transcriber=Slow(), timeout_s=0.05)
    started = time.monotonic()
    r = post(client, make_wav())
    assert time.monotonic() - started < 0.5  # the answer does not wait for the slow call
    assert_error(r, "upstream_error")
    assert spent(ledger_file) == 500


def test_any_other_upstream_error_is_generic_and_the_booking_stands(make_client, make_wav, ledger_file):
    client, _ = make_client(transcriber=FakeTranscriber(error=RuntimeError("secret detail")))
    r = post(client, make_wav())
    assert_error(r, "upstream_error")
    assert "secret detail" not in r.text
    assert spent(ledger_file) == 500


def test_a_used_up_budget_switches_voice_off_for_good(make_client, make_wav, ledger_file):
    spy = Spy(error=BudgetExhausted())
    client, _ = make_client(transcriber=spy)
    assert_error(post(client, make_wav()), "voice_off")
    assert_error(post(client, make_wav()), "voice_off")
    assert len(spy.calls) == 1  # the second request never reached the transcriber
    assert client.get(STATUS).json() == {"enabled": False}
    assert json.loads(ledger_file.read_text())["off"] is True


@pytest.mark.parametrize("result", [None, 123, ["a"], b"bytes", {"t": "x"}])
def test_a_transcript_that_is_not_text_is_an_upstream_error(make_client, make_wav, result):
    client, _ = make_client(transcriber=FakeTranscriber(result))
    assert_error(post(client, make_wav()), "upstream_error")


def test_a_transcript_is_limited_to_5000_characters(make_client, make_wav):
    client, _ = make_client(transcriber=FakeTranscriber("a" * 5000))
    assert post(client, make_wav()).json()["transcript"] == "a" * 5000
    client, _ = make_client(transcriber=FakeTranscriber("a" * 5001))
    assert_error(post(client, make_wav()), "upstream_error")


# --- logs and disk ---

def marked(make_wav, **forge):
    return make_wav(payload=(AUDIO * 20)[:280], **forge)  # 140 samples made of the marker bytes


def unreadable_ledger(client, make_wav, ledger_file):
    ledger_file.write_text("{broken")
    return post(client, marked(make_wav))


SCENARIOS = {  # name: (transcriber factory or None, config changes, what to do)
    "success": (lambda: FakeTranscriber(TEXT), {}, lambda c, w, f: post(c, marked(w))),
    "no consent": (None, {}, lambda c, w, f: post(c, marked(w), headers={"Content-Type": "audio/wav"})),
    "bad lang": (None, {}, lambda c, w, f: post(c, marked(w), params={"lang": "xx"})),
    "bad content type": (None, {}, lambda c, w, f: post(c, marked(w), headers={"X-Consent": "1", "Content-Type": "text/plain"})),
    "bad audio": (None, {}, lambda c, w, f: post(c, marked(w, riff_size=999))),
    "too long": (None, {}, lambda c, w, f: post(c, w(payload=(AUDIO * 140_000)[:1_952_000]))),
    "too large": (None, {}, lambda c, w, f: post(c, AUDIO * 250_000)),
    "rate limited": (None, {"per_ip_per_min": 1}, lambda c, w, f: (post(c, marked(w)), post(c, marked(w)))),
    "ledger limit": (None, {"limit_micro": 100}, lambda c, w, f: post(c, marked(w))),
    "ledger unreadable": (None, {}, unreadable_ledger),
    "upstream error": (lambda: FakeTranscriber(error=RuntimeError(f"{TEXT} {AUDIO.decode()}")), {}, lambda c, w, f: post(c, marked(w))),
    "upstream timeout": (Slow, {"timeout_s": 0.05}, lambda c, w, f: post(c, marked(w))),
    "budget used up": (lambda: FakeTranscriber(error=BudgetExhausted(TEXT)), {}, lambda c, w, f: post(c, marked(w))),
    "invalid output": (lambda: FakeTranscriber(TEXT * 400), {}, lambda c, w, f: post(c, marked(w))),
}


@pytest.mark.parametrize("name", list(SCENARIOS))
def test_neither_audio_nor_transcript_text_reaches_the_logs(name, make_client, make_wav, ledger_file, caplog):
    factory, changes, act = SCENARIOS[name]
    client, _ = make_client(transcriber=factory() if factory else None, **changes)
    with caplog.at_level(logging.DEBUG):
        act(client, make_wav, ledger_file)
    assert AUDIO.decode() not in caplog.text
    assert TEXT not in caplog.text


def test_an_upstream_failure_is_logged_by_exception_type_only(make_client, make_wav, caplog):
    client, _ = make_client(transcriber=FakeTranscriber(error=RuntimeError(TEXT)))
    with caplog.at_level(logging.DEBUG):
        post(client, make_wav())
    assert "RuntimeError" in caplog.text and TEXT not in caplog.text


def test_audio_is_never_written_to_disk(make_client, make_wav, ledger_file, monkeypatch):
    opened = []
    real_open, real_os_open = builtins.open, os.open

    def spying_open(file, mode="r", *args, **kwargs):
        if any(c in mode for c in "wax+"):
            opened.append(str(file))
        return real_open(file, mode, *args, **kwargs)

    def spying_os_open(path, flags, *args, **kwargs):
        if flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT):
            opened.append(str(path))
        return real_os_open(path, flags, *args, **kwargs)

    client, _ = make_client()
    monkeypatch.setattr(builtins, "open", spying_open)
    monkeypatch.setattr(io, "open", spying_open)
    monkeypatch.setattr(os, "open", spying_os_open)
    assert post(client, make_wav()).status_code == 200
    assert_error(post(client, b"junk"), "bad_audio")
    assert opened  # the spy works: the ledger's own temporary file was seen
    assert set(opened) == {str(ledger_file) + ".tmp"}
