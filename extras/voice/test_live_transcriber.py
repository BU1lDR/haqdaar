"""The live speech-to-text client, tested against a stub HTTP server on this machine. Nothing here reaches any other address:
the network guard in conftest fails a test that tries."""
import email.policy
import http.server
import json
import logging
import threading
import time
from email.parser import BytesParser

import pytest

from extras.voice import transcribe
from extras.voice.transcribe import BudgetExhausted

KEY = "K-SECRET-123"
AUDIO = b"RIFF\r\n--x\x00\xff\n\r\nDATA"  # awkward bytes on purpose: the client must not treat the audio as text
GOOD = {"SPEECH_API_URL": "https://speech.invalid/v1/x", "SPEECH_MODEL": "model-1", "SPEECH_API_KEY": KEY}


class Stub:
    """A tiny HTTP server on 127.0.0.1 (the system picks the port). It records every request and sends back what was set."""

    def __init__(self):
        self.requests = []  # (method, path, headers, body)
        self.status, self.headers, self.body = 200, {}, b"{}"
        self.delay = 0.0  # seconds to wait before answering
        self.drip = None  # when set: seconds between single bytes of the body
        self.closed = False
        stub = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
                stub.requests.append((self.command, self.path, self.headers, body))
                try:
                    time.sleep(stub.delay)
                    self.send_response(stub.status)
                    for name, value in stub.headers.items():
                        self.send_header(name, value)
                    if stub.drip is None and "Transfer-Encoding" not in stub.headers:
                        self.send_header("Content-Length", str(len(stub.body)))
                    self.end_headers()
                    if stub.drip is None:
                        self.wfile.write(stub.body)
                    else:
                        for i in range(len(stub.body)):
                            self.wfile.write(stub.body[i:i + 1])
                            self.wfile.flush()
                            time.sleep(stub.drip)
                except OSError:
                    pass  # the client gave up and closed the connection

            do_GET = do_POST  # a client that follows a redirect sends a GET; record that too

            def log_message(self, *args):
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()

    @property
    def url(self):
        return f"http://127.0.0.1:{self.server.server_address[1]}/v1/transcribe"

    def says(self, reply):
        self.body = json.dumps(reply).encode()

    def close(self):
        if not self.closed:
            self.closed = True
            self.server.shutdown()
            self.server.server_close()


@pytest.fixture
def make_stub():
    stubs = []

    def make():
        stubs.append(Stub())
        return stubs[-1]

    yield make
    for stub in stubs:
        stub.close()


@pytest.fixture
def stub(make_stub):
    return make_stub()


def client(stub, **settings):
    return transcribe.LiveTranscriber(stub.url, KEY, "model-1", **settings)


def parts_of(headers, body):
    """The named parts of a multipart/form-data request body."""
    raw = b"Content-Type: " + headers["Content-Type"].encode() + b"\r\n\r\n" + body
    message = BytesParser(policy=email.policy.HTTP).parsebytes(raw)
    return {part.get_param("name", header="content-disposition"): part for part in message.iter_parts()}


def logged(caplog):
    return " ".join(record.getMessage() for record in caplog.records)


def carries_no_earlier_error(error):
    """The original error can hold the address the service was reached at, so the one we raise must not chain to it."""
    return error.__cause__ is None and (error.__context__ is None or error.__suppress_context__)


# --- what is sent -----------------------------------------------------------------------------------------------------

def test_it_sends_one_multipart_post_with_the_key_the_settings_and_the_audio(stub):
    stub.says({"sessionId": "s1", "transcript": "namaste", "audioDurationMs": 1000, "turns": []})
    assert client(stub).transcribe(AUDIO, "hi") == "namaste"
    [(method, path, headers, body)] = stub.requests
    assert method == "POST" and path == "/v1/transcribe"
    assert headers["Authorization"] == f"Bearer {KEY}"
    assert headers["Accept"] == "application/json"
    assert headers["Content-Type"].startswith("multipart/form-data; boundary=")
    parts = parts_of(headers, body)
    assert set(parts) == {"request", "audio"}
    assert parts["request"].get_content_type() == "application/json"
    assert json.loads(parts["request"].get_payload(decode=True)) == {
        "model": "model-1", "audioEncoding": "WAV", "mode": "PUSH_TO_TALK", "languageBias": ["Hindi"]}
    assert parts["audio"].get_content_type() == "audio/wav"
    assert parts["audio"].get_filename() == "audio.wav"  # without a file name many servers read the part as a plain field
    assert parts["audio"].get_payload(decode=True) == AUDIO


def test_the_boundary_is_new_for_every_request_so_the_audio_cannot_close_the_part_it_sits_in(stub):
    """Someone who can choose the audio bytes could add a part of their own (a different model, say) if they could
    guess the boundary."""
    stub.says({"transcript": "ok"})
    one = client(stub)
    one.transcribe(AUDIO, "hi")
    one.transcribe(AUDIO, "hi")
    boundaries = [headers["Content-Type"].split("boundary=")[1] for _, _, headers, _ in stub.requests]
    assert len(boundaries) == 2 and boundaries[0] != boundaries[1]
    assert all(len(b) >= 24 for b in boundaries)


@pytest.mark.parametrize("wav", ["text", None, 5, [1, 2]])
def test_audio_that_is_not_bytes_is_refused_before_anything_is_sent(stub, wav):
    with pytest.raises(ValueError):
        client(stub).transcribe(wav, "hi")
    assert stub.requests == []


def test_audio_given_as_a_bytearray_is_sent_as_it_is(stub):
    stub.says({"transcript": "ok"})
    assert client(stub).transcribe(bytearray(AUDIO), "hi") == "ok"
    [(_, _, headers, body)] = stub.requests
    assert parts_of(headers, body)["audio"].get_payload(decode=True) == AUDIO


def test_english_asks_for_english(stub):
    stub.says({"transcript": "hello"})
    assert client(stub).transcribe(AUDIO, "en") == "hello"
    [(_, _, headers, body)] = stub.requests
    assert json.loads(parts_of(headers, body)["request"].get_payload(decode=True))["languageBias"] == ["English"]


@pytest.mark.parametrize("lang", ["", "fr", "HI", "hi ", None])
def test_any_other_language_is_refused_before_anything_is_sent(stub, lang):
    with pytest.raises(ValueError):
        client(stub).transcribe(AUDIO, lang)
    assert stub.requests == []


def test_proxy_settings_in_the_environment_are_ignored(make_stub, monkeypatch):
    proxy, speech = make_stub(), make_stub()
    speech.says({"transcript": "ok"})
    for name in ("http_proxy", "HTTP_PROXY", "https_proxy", "HTTPS_PROXY", "all_proxy", "ALL_PROXY"):
        monkeypatch.setenv(name, proxy.url)
    for name in ("no_proxy", "NO_PROXY"):
        monkeypatch.delenv(name, raising=False)
    assert client(speech).transcribe(AUDIO, "hi") == "ok"
    assert proxy.requests == [] and len(speech.requests) == 1


# --- what comes back --------------------------------------------------------------------------------------------------

def test_silence_comes_back_as_an_empty_transcript(stub):
    stub.says({"transcript": ""})
    assert client(stub).transcribe(AUDIO, "hi") == ""


@pytest.mark.parametrize("body", [
    b"", b"not json", b"\xff\xfe\x00", b"[]", b'"text"', b"null", b"{}",
    b'{"transcript": null}', b'{"transcript": 5}', b'{"transcript": ["a"]}',
])
def test_a_reply_without_a_text_transcript_is_unusable(stub, body):
    stub.body = body
    with pytest.raises(transcribe.UpstreamError):
        client(stub).transcribe(AUDIO, "hi")


def test_a_reply_sent_in_chunks_is_read(stub):
    """Real servers often send JSON with Transfer-Encoding: chunked rather than a length."""
    stub.headers = {"Transfer-Encoding": "chunked"}
    stub.body = b"14\r\n" + b'{"transcript": "hi"}' + b"\r\n0\r\n\r\n"
    assert client(stub).transcribe(AUDIO, "hi") == "hi"


def test_a_reply_whose_chunk_framing_is_broken_is_an_upstream_error(stub):
    stub.headers = {"Transfer-Encoding": "chunked"}
    stub.body = b"zz\r\nhello\r\n0\r\n\r\n"
    with pytest.raises(transcribe.UpstreamError):
        client(stub).transcribe(AUDIO, "hi")


def test_a_reply_at_the_size_limit_is_read_and_one_byte_over_is_refused(stub):
    answer = b'{"transcript": "x"}'
    stub.body = answer + b" " * (transcribe.MAX_REPLY_BYTES - len(answer))
    assert client(stub).transcribe(AUDIO, "hi") == "x"
    stub.body += b" "
    with pytest.raises(transcribe.UpstreamError):
        client(stub).transcribe(AUDIO, "hi")


def test_a_payment_required_answer_means_the_budget_is_used_up(stub):
    stub.status, stub.body = 402, f'{{"error": "{KEY}"}}'.encode()
    with pytest.raises(BudgetExhausted) as caught:
        client(stub).transcribe(AUDIO, "hi")
    assert KEY not in str(caught.value)
    assert carries_no_earlier_error(caught.value)
    assert len(stub.requests) == 1


@pytest.mark.parametrize("status", [400, 401, 403, 404, 406, 413, 429, 500, 502, 503])
def test_every_other_error_status_is_an_upstream_error_that_repeats_nothing_and_is_not_retried(stub, status):
    stub.status, stub.body = status, f'{{"error": "{KEY} {stub.url}"}}'.encode()
    with pytest.raises(transcribe.UpstreamError) as caught:
        client(stub).transcribe(AUDIO, "hi")
    assert not isinstance(caught.value, BudgetExhausted)
    text = str(caught.value)
    assert KEY not in text and "127.0.0.1" not in text and "error" not in text
    assert carries_no_earlier_error(caught.value)
    assert len(stub.requests) == 1


@pytest.mark.parametrize("status", [301, 302, 303, 307, 308])
def test_a_redirect_is_not_followed_so_the_key_cannot_go_elsewhere(make_stub, status):
    elsewhere, first = make_stub(), make_stub()
    first.status, first.headers = status, {"Location": elsewhere.url}
    with pytest.raises(transcribe.UpstreamError):
        client(first).transcribe(AUDIO, "hi")
    assert elsewhere.requests == []


# --- time and failure -------------------------------------------------------------------------------------------------

def test_a_service_that_cannot_be_reached_is_an_upstream_error(make_stub):
    gone = make_stub()
    url = gone.url
    gone.close()
    with pytest.raises(transcribe.UpstreamError) as caught:
        transcribe.LiveTranscriber(url, KEY, "model-1").transcribe(AUDIO, "hi")
    assert "127.0.0.1" not in str(caught.value)
    assert carries_no_earlier_error(caught.value)


def test_a_silent_service_is_given_up_on_after_the_timeout(stub):
    stub.delay = 3.0
    start = time.monotonic()
    with pytest.raises(transcribe.UpstreamError):
        client(stub, timeout_s=0.3).transcribe(AUDIO, "hi")
    assert time.monotonic() - start < 2.0


def test_a_reply_that_trickles_in_is_cut_off_at_the_deadline(stub):
    stub.says({"transcript": "slow"})  # 22 bytes
    stub.drip = 0.1  # just over two seconds in all, and never silent for as long as the timeout
    start = time.monotonic()
    with pytest.raises(transcribe.UpstreamError):
        client(stub, timeout_s=0.5).transcribe(AUDIO, "hi")
    assert time.monotonic() - start < 1.5  # cut off near the deadline, not after the whole reply


def test_the_client_logs_nothing_and_keeps_the_key_out_of_its_text_form(stub, caplog):
    with caplog.at_level(logging.DEBUG):
        stub.says({"transcript": "private words"})
        one = client(stub)
        assert one.transcribe(AUDIO, "hi") == "private words"
        stub.status = 500
        with pytest.raises(transcribe.UpstreamError):
            one.transcribe(AUDIO, "hi")
    assert caplog.records == []
    assert KEY not in repr(one) and KEY not in str(one)


# --- what is accepted ---------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("url", [
    "https://speech.invalid/v1/x", "https://speech.invalid:8443/v1/x",
    "http://127.0.0.1:9/x", "http://localhost:9/x", "http://[::1]:9/x",
])
def test_https_addresses_and_plain_http_to_this_machine_are_accepted(url):
    transcribe.LiveTranscriber(url, KEY, "model-1")


@pytest.mark.parametrize("url", [
    "", "   ", "speech.invalid/v1/x", "http://speech.invalid/v1/x", "http://127.0.0.1.evil.invalid/x",
    "http://localhost.evil.invalid/x", "ftp://speech.invalid/x", "file:///etc/passwd", "https://", "https:///x",
    "https://user:MARKER-6@speech.invalid/x", "https://speech.invalid/x y", "https://speech.invalid/x\r\nX: y",
    "https://[::1/x", None, 5, b"https://speech.invalid/",
    "https://speech.invalid:abc/x", "https://speech.invalid:99999/x",  # a port that is not a port
    "http://10.0.0.1/x", "http://192.168.1.1/x", "http://169.254.169.254/latest/meta-data", "http://0.0.0.0/x",
])  # plain http is for this machine only: other private and link-local addresses are not it
def test_any_other_address_is_refused_and_the_message_names_the_setting_not_the_value(url):
    with pytest.raises(ValueError) as caught:
        transcribe.LiveTranscriber(url, KEY, "model-1")
    text = str(caught.value)
    assert "SPEECH_API_URL" in text
    assert KEY not in text and "MARKER-6" not in text and "evil" not in text


@pytest.mark.parametrize("key", ["", "has space", "line\r\nbreak", "tab\t", "naïve", " lead", None, 5])
def test_a_key_that_is_not_plain_printable_text_is_refused_without_repeating_it(key):
    with pytest.raises(ValueError) as caught:
        transcribe.LiveTranscriber("https://speech.invalid/x", key, "model-1")
    text = str(caught.value)
    assert "SPEECH_API_KEY" in text
    assert not isinstance(key, str) or not key.strip() or key.strip() not in text


@pytest.mark.parametrize("model", ["", "   ", None, 5])
def test_a_model_that_is_not_text_is_refused(model):
    with pytest.raises(ValueError) as caught:
        transcribe.LiveTranscriber("https://speech.invalid/x", KEY, model)
    assert "SPEECH_MODEL" in str(caught.value)


def test_the_model_name_is_sent_without_the_spaces_around_it(stub):
    stub.says({"transcript": "ok"})
    transcribe.LiveTranscriber(stub.url, KEY, "  model-1\n").transcribe(AUDIO, "hi")
    [(_, _, headers, body)] = stub.requests
    assert json.loads(parts_of(headers, body)["request"].get_payload(decode=True))["model"] == "model-1"


@pytest.mark.parametrize("timeout_s", [0, -1, 121, float("nan"), float("inf"), None, "5", True])
def test_a_timeout_that_is_missing_or_unreasonable_is_refused(timeout_s):
    with pytest.raises(ValueError):
        transcribe.LiveTranscriber("https://speech.invalid/x", KEY, "model-1", timeout_s=timeout_s)


@pytest.mark.parametrize("timeout_s", [0.1, 1, 20.0, 120])
def test_a_timeout_from_a_tenth_of_a_second_to_two_minutes_is_accepted(timeout_s):
    transcribe.LiveTranscriber("https://speech.invalid/x", KEY, "model-1", timeout_s=timeout_s)


# --- the settings in the environment ----------------------------------------------------------------------------------

def test_the_three_settings_in_the_environment_make_a_client():
    assert isinstance(transcribe.from_env(GOOD), transcribe.LiveTranscriber)


def test_the_client_made_from_the_environment_uses_the_trimmed_settings(stub):
    environ = {"SPEECH_API_URL": f" {stub.url} ", "SPEECH_MODEL": " model-1 ", "SPEECH_API_KEY": f" {KEY}\n"}
    stub.says({"transcript": "ok"})
    assert transcribe.from_env(environ).transcribe(AUDIO, "hi") == "ok"
    [(_, _, headers, body)] = stub.requests
    assert headers["Authorization"] == f"Bearer {KEY}"
    assert json.loads(parts_of(headers, body)["request"].get_payload(decode=True))["model"] == "model-1"


def test_with_no_speech_settings_at_all_there_is_no_client_and_nothing_is_logged(caplog):
    with caplog.at_level(logging.DEBUG, logger="extras.voice"):
        assert transcribe.from_env({}) is None
        assert transcribe.from_env({name: "  " for name in GOOD}) is None
    assert caplog.records == []


@pytest.mark.parametrize("missing", sorted(GOOD))
def test_with_one_setting_missing_there_is_no_client_and_the_log_names_it(missing, caplog):
    environ = {name: value for name, value in GOOD.items() if name != missing}
    with caplog.at_level(logging.WARNING, logger="extras.voice"):
        assert transcribe.from_env(environ) is None
    assert missing in logged(caplog)
    assert KEY not in logged(caplog)


@pytest.mark.parametrize("name, value", [
    ("SPEECH_API_URL", "http://MARKER-7.invalid/x"),
    ("SPEECH_API_KEY", "MARKER-7 with spaces"),
])
def test_an_unusable_setting_gives_no_client_and_the_log_names_it_without_its_value(name, value, caplog):
    environ = {**GOOD, name: value}
    with caplog.at_level(logging.WARNING, logger="extras.voice"):
        assert transcribe.from_env(environ) is None
    assert name in logged(caplog)
    assert "MARKER-7" not in logged(caplog) and KEY not in logged(caplog)
