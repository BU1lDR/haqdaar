"""Speech-to-text behind one small interface: transcribe(wav, lang) -> text.

Tests and the demo server use FakeTranscriber, which never opens a connection. LiveTranscriber is the real client:
standard library only, one POST per call, no retries, no redirects, no proxy settings from the environment.

What it sends comes from the provider's reference docs as read on 2026-11-24. It has never been exercised against the
live service, so check it again on the first live call. The address, the model name and the key are settings
(SPEECH_API_URL, SPEECH_MODEL, SPEECH_API_KEY), never code.
  - multipart body: a JSON part named "request" (model, audioEncoding "WAV", mode "PUSH_TO_TALK", languageBias as a
    list holding a language name) and a file part named "audio"
  - the reply is JSON with a "transcript" string; silence gives an empty transcript with HTTP 200
  - price: $0.18 per hour of audio, which is what ledger.PRICE_MICRO_PER_SECOND assumes
UNVERIFIED: that HTTP 402 means the budget is used up (the docs list 400, 413, 429 and 500, not 402). The ledger is the
real stop either way: a 402 that means something else switches voice off, which fails closed.
"""
import http.client
import ipaddress
import json
import logging
import secrets
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit

log = logging.getLogger(__name__)

MAX_REPLY_BYTES = 256 * 1024  # a transcript is a few kilobytes: a reply near this size is not one
LANGUAGE_BIAS = {"hi": "Hindi", "en": "English"}
SETTINGS = ("SPEECH_API_URL", "SPEECH_MODEL", "SPEECH_API_KEY")


class BudgetExhausted(Exception):
    """The provider says the budget is used up. The route switches voice off for good."""


class UpstreamError(Exception):
    """The speech service could not be reached, or its answer is not usable. The message is fixed text (at most a
    status number): it never holds the address, the key or anything the service sent."""


class FakeTranscriber:
    """Returns what it was given, or raises the error it was given. It never opens a connection."""

    def __init__(self, result="papa guzar gaye, SBI aur HDFC mein account hai, nominee nahi hai", error=None):
        self.result, self.error = result, error

    def transcribe(self, wav, lang):
        if self.error is not None:
            raise self.error
        return self.result


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """A redirect would carry the key to whatever address the service names, so none is followed."""

    def redirect_request(self, *args, **kwargs):
        return None


def _plain(text):
    return isinstance(text, str) and bool(text) and text.isascii() and text.isprintable() and " " not in text


def _is_local(host):
    if host == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def _checked_url(url):
    if _plain(url):
        try:
            parts = urlsplit(url)
            parts.port  # raises ValueError for a port that is not a number in range
        except ValueError:
            parts = None
        if parts and parts.hostname and "@" not in parts.netloc:
            if parts.scheme == "https" or (parts.scheme == "http" and _is_local(parts.hostname)):
                return url
    raise ValueError("SPEECH_API_URL must be an https address, or an http address on this machine")


def _checked_key(key):
    if not _plain(key):
        raise ValueError("SPEECH_API_KEY must be one run of plain ASCII characters, with no spaces")
    return key


def _checked_model(model):
    if not isinstance(model, str) or not model.strip():
        raise ValueError("SPEECH_MODEL must be a non-empty name")
    return model.strip()


def _checked_timeout(timeout_s):
    if isinstance(timeout_s, bool) or not isinstance(timeout_s, (int, float)) or not 0 < timeout_s <= 120:
        raise ValueError("timeout_s must be a number of seconds above 0 and at most 120")
    return timeout_s


def _read_within(reply, deadline):
    """The whole reply, or UpstreamError once it is too big or the deadline has passed. The socket timeout only
    catches silence: a reply that trickles in a byte at a time needs the deadline."""
    chunks, size = [], 0
    while chunk := reply.read1(8192):
        size += len(chunk)
        if size > MAX_REPLY_BYTES or time.monotonic() > deadline:
            raise UpstreamError("the speech service reply was too large or too slow")
        chunks.append(chunk)
    return b"".join(chunks)


class LiveTranscriber:
    """transcribe(wav, lang) sends one WAV clip and returns the transcript, which is "" for silence.

    The address must be https, or http to this machine. timeout_s is how long to wait for the service to answer or
    to send the next piece of its reply, and it also bounds how long the reply may take to arrive in full once it
    has started. Waiting for the reply to begin can take a little longer when the service sends its headers one
    byte at a time; the route's own timeout still frees the request. Nothing is retried: the ledger books one
    worst-case clip per request, and whether a failed call is billed is not known. The only failures that leave
    this method are UpstreamError, BudgetExhausted and ValueError (an unsupported language).
    """

    def __init__(self, url, key, model, timeout_s=20.0):
        self._url = _checked_url(url)
        self._key = _checked_key(key)
        self._model = _checked_model(model)
        self._timeout_s = _checked_timeout(timeout_s)
        self._opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect)

    def transcribe(self, wav, lang):
        if not isinstance(lang, str) or lang not in LANGUAGE_BIAS:
            raise ValueError("lang must be 'hi' or 'en'")
        if not isinstance(wav, (bytes, bytearray)):
            raise ValueError("wav must be bytes")
        boundary = secrets.token_hex(16)
        settings = json.dumps({"model": self._model, "audioEncoding": "WAV", "mode": "PUSH_TO_TALK",
                               "languageBias": [LANGUAGE_BIAS[lang]]})
        body = b"".join((
            f'--{boundary}\r\nContent-Disposition: form-data; name="request"\r\n'
            f"Content-Type: application/json\r\n\r\n{settings}\r\n".encode(),
            f'--{boundary}\r\nContent-Disposition: form-data; name="audio"; filename="audio.wav"\r\n'
            "Content-Type: audio/wav\r\n\r\n".encode(),
            bytes(wav),
            f"\r\n--{boundary}--\r\n".encode(),
        ))
        request = urllib.request.Request(self._url, data=body, method="POST", headers={
            "Authorization": f"Bearer {self._key}",
            "Accept": "application/json",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        })
        deadline = time.monotonic() + self._timeout_s
        try:
            with self._opener.open(request, timeout=self._timeout_s) as reply:
                raw = _read_within(reply, deadline)
        except urllib.error.HTTPError as err:
            status = err.code
            err.close()
            if status == 402:
                raise BudgetExhausted("the speech service says the budget is used up") from None
            raise UpstreamError(f"the speech service answered with status {status}") from None
        except (OSError, http.client.HTTPException):
            raise UpstreamError("the speech service could not be reached or sent an unusable reply") from None
        try:
            transcript = json.loads(raw)["transcript"]
        except (ValueError, KeyError, TypeError):
            transcript = None
        if not isinstance(transcript, str):
            raise UpstreamError("the speech service reply has no text transcript")
        return transcript


def from_env(environ):
    """A LiveTranscriber from the three speech settings, or None.

    Nothing set: None and no log line, because voice is simply not configured. Some missing or unusable: None and a
    log line that names the setting, never its value."""
    values = {name: (environ.get(name) or "").strip() for name in SETTINGS}
    if not any(values.values()):
        return None
    missing = [name for name, value in values.items() if not value]
    if missing:
        log.error("speech-to-text is off: %s not set", ", ".join(missing))
        return None
    try:
        return LiveTranscriber(values["SPEECH_API_URL"], values["SPEECH_API_KEY"], values["SPEECH_MODEL"])
    except ValueError as err:
        log.error("speech-to-text is off: %s", err)  # the message names the setting, never its value
        return None
