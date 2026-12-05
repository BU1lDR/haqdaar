"""Client for the model gateway: one POST per call to <address>/v1/model/<id>/converse, the key in the x-api-key header.
Standard library only. ASCII only.

An error carries a kind (and the HTTP status when a reply came) and nothing else: never the key, the address, a request
or a reply, so nothing here can leak one into a log line, a traceback or a response. Kinds, with what is done about each:

  retried once   server (any 5xx but 504, after 2 s; this includes the gateway's own 503 with the header
                 x-proxy-error: BUDGET_STORE_UNAVAILABLE, sent when it cannot read its budget table, with no model called),
                 busy (429 "Too Many Requests", after 2 s), throttled (429 ThrottlingException, after 2 to 5 s)
  switches off   quota, monthly, forbidden, ended: asked about once, then every call refuses at once until a restart
  not retried    timeout (504 or the call's own deadline), too_large, bad_request, model_not_allowed, bad_path, rejected,
                 bad_reply (not a Converse reply), network (no reply at all)
"""
import http.client
import json
import logging
import math
import random
import re
import ssl
import threading
import time
import urllib.parse
from typing import NamedTuple

log = logging.getLogger("app.gateway")

NOVA = "global.amazon.nova-2-lite-v1:0"
HAIKU = "global.anthropic.claude-haiku-4-5-20251001-v1:0"
MODELS = (NOVA, HAIKU)
MAX_TOKENS = 1500    # the gateway's own cap on maxTokens
MAX_BODY = 300_000   # the gateway's cap on a request body, in bytes
MAX_REPLY = 1 << 18  # a bigger reply is refused: an answer is at most 1500 tokens
CHUNK = 1 << 14
PERMANENT = frozenset({"quota", "monthly", "forbidden", "ended"})

_USAGE = ("inputTokens", "outputTokens", "totalTokens", "cacheReadInputTokens", "cacheWriteInputTokens")
_BY_STATUS = {400: "bad_request", 404: "bad_path", 410: "ended", 413: "too_large", 504: "timeout"}
_LABEL = r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
_URL = re.compile(r"(https?)://(" + _LABEL + r"(?:\." + _LABEL + r")*)(?::([0-9]{1,5}))?((?:/[A-Za-z0-9._~-]*)*)")
_KEY = re.compile(r"[!-~]+")
_NUMBER = re.compile(r"[0-9]+(?:\.[0-9]+)?")


class GatewayError(Exception):
    def __init__(self, kind, status=None):
        super().__init__(kind, status)
        self.kind, self.status = kind, status

    def __str__(self):
        return f"model gateway: {self.kind}" + ("" if self.status is None else f" (HTTP {self.status})")


class Answer(NamedTuple):
    text: str
    stop: str
    usage: dict
    tool_uses: tuple  # (id, name, input) per tool call the model asked for


class Gateway:
    """Safe to share between threads. `total_s` bounds one call, a retry and a second address included."""

    def __init__(self, url, key, *, total_s=35.0, sleep=time.sleep, clock=time.monotonic, rand=random.uniform):
        match = _URL.fullmatch(url) if isinstance(url, str) else None
        if match is None:
            raise ValueError("LLM_API_URL is not a usable address: expected https://host[:port][/path], or http for localhost")
        scheme, host, port, path = match.groups()
        port = int(port) if port else (443 if scheme == "https" else 80)
        if not 0 < port < 65536 or (scheme == "http" and host.lower() not in ("localhost", "127.0.0.1")):
            raise ValueError("LLM_API_URL is not a usable address: expected https://host[:port][/path], or http for localhost")
        if not isinstance(key, str) or _KEY.fullmatch(key) is None:
            raise ValueError("LLM_API_KEY must be one run of visible ASCII characters")
        base = path.rstrip("/")
        # The setting may be the bare host or a stage address ending in /v1: both are tried, in this order, until one works.
        self._ways = (base[:-3], base) if base.endswith("/v1") else (base,)
        self._host, self._port, self._tls, self._key = host, port, scheme == "https", key
        self._ctx = ssl.create_default_context() if self._tls else None
        self._total_s, self._sleep, self._clock, self._rand = total_s, sleep, clock, rand
        self._lock = threading.Lock()
        self._way = None  # the index in _ways that has worked
        self.latched = self._latched_status = None
        self.spent_inr = self.cap_inr = None  # the gateway's own meter, read from every reply

    def converse(self, model, messages, *, max_tokens, system=None, tools=None, temperature=None):
        if type(max_tokens) is not int or max_tokens < 1:
            raise ValueError("max_tokens must be a whole number of at least 1")
        config = {"maxTokens": min(max_tokens, MAX_TOKENS)}
        if temperature is not None:  # left out, the model's own default applies
            if type(temperature) not in (int, float) or not 0 <= temperature <= 1:  # a NaN fails the comparison too
                raise ValueError("temperature must be a number from 0 to 1")
            config["temperature"] = temperature
        body = {"messages": messages, "inferenceConfig": config}
        if system is not None:
            body["system"] = system
        if tools is not None:
            body["toolConfig"] = {"tools": tools}
        return self.request(model, body)

    def request(self, model, body, *, send_key=True):
        """Send `body` as given (the caller's copy is not touched). `send_key=False` is for the probe that checks the
        gateway refuses a call with no key."""
        if not isinstance(model, str) or not model:
            raise ValueError("model must be a non-empty string")
        if self.latched is not None:
            raise GatewayError(self.latched, self._latched_status)
        payload = json.dumps(body, separators=(",", ":"), allow_nan=False).encode()
        if len(payload) > MAX_BODY:
            raise GatewayError("too_large")
        tail = "/v1/model/" + urllib.parse.quote(model, safe="") + "/converse"
        deadline = self._clock() + self._total_s
        proven = self._way
        for way in range(len(self._ways)) if proven is None else (proven,):
            try:
                answer = self._exchange(self._ways[way] + tail, payload, send_key, deadline)
            except GatewayError as e:
                error = e
            else:
                self._way = way
                return answer
            if proven is not None or error.kind != "bad_path":
                break
        self._failed(error)
        raise error

    def _failed(self, error):
        log.warning("%s", error)
        if error.kind in PERMANENT:
            with self._lock:
                first = self.latched is None
                if first:
                    self.latched, self._latched_status = error.kind, error.status
            if first:
                # ponytail: stays off until the process restarts, even for "monthly", which the gateway lifts on the 1st
                # ponytail: an unknown 403 counts as "forbidden" (key bad or disabled), so it switches off and alerts
                log.error("model gateway switched off (%s): every call is refused until the app restarts", error.kind)

    def _exchange(self, path, payload, send_key, deadline):
        for attempt in (0, 1):
            try:
                return self._once(path, payload, send_key, deadline)
            except GatewayError as e:
                wait = self._wait(e.kind) if attempt == 0 else None
                if wait is None or self._clock() + wait >= deadline:
                    raise
            self._sleep(wait)  # outside the handler, so the second try's error does not carry the first

    def _wait(self, kind):
        if kind in ("server", "busy"):
            return 2.0
        if kind == "throttled":
            return self._rand(2.0, 5.0)
        return None

    def _once(self, path, payload, send_key, deadline):
        headers = {"content-type": "application/json"}
        if send_key:
            headers["x-api-key"] = self._key
        conn = resp = None
        try:
            # ponytail: a new connection per call, no keep-alive pool; add one if connect time shows in the latency numbers
            conn = self._connection(self._left(deadline))
            conn.connect()
            sock = conn.sock  # kept apart: getresponse() lets go of conn.sock when the reply says it will close
            conn.request("POST", path, payload, headers)
            sock.settimeout(self._left(deadline))
            # ponytail: the status line and headers are bounded per read, not in total; the gateway's own cut-off ends a stall
            resp = conn.getresponse()
            self._meter(resp)
            status, body = resp.status, bytearray()
            while not resp.isclosed():  # reading the last byte closes the socket for good: do not touch it again
                sock.settimeout(self._left(deadline))
                chunk = resp.read1(CHUNK)
                if not chunk:
                    break
                body += chunk
                if len(body) > MAX_REPLY:
                    raise GatewayError("bad_reply", status)
        except TimeoutError:  # first: it is an OSError too
            raise GatewayError("timeout") from None
        except (OSError, http.client.HTTPException):
            raise GatewayError("network") from None
        finally:
            if resp is not None:
                resp.close()
            if conn is not None:
                conn.close()
        if status == 200:
            return _answer(bytes(body))
        raise GatewayError(_refusal(status, body), status)

    def _connection(self, timeout):
        if self._tls:
            return http.client.HTTPSConnection(self._host, self._port, timeout=timeout, context=self._ctx)
        return http.client.HTTPConnection(self._host, self._port, timeout=timeout)

    def _left(self, deadline):
        left = deadline - self._clock()
        if left <= 0:
            raise TimeoutError  # never hand a socket 0 or less: that would mean "do not wait"
        return left

    def _meter(self, resp):
        spent, cap = _number(resp.getheader("x-budget-spent-inr")), _number(resp.getheader("x-budget-cap-inr"))
        if spent is not None:
            self.spent_inr = spent
        if cap is not None:
            self.cap_inr = cap


def _number(text):
    if text is not None and _NUMBER.fullmatch(text):
        value = float(text)
        if math.isfinite(value):
            return value
    return None


def _count(value):
    return value if type(value) is int and value >= 0 else 0


def _refusal(status, body):
    text = bytes(body).decode("utf-8", "replace")
    if status == 403:
        if "Missing Authentication Token" in text:
            return "bad_path"
        return "model_not_allowed" if "MODEL_NOT_ALLOWED" in text else "forbidden"
    if status == 429:
        if "QUOTA_EXHAUSTED" in text:
            return "quota"
        if "Limit Exceeded" in text:
            return "monthly"
        return "throttled" if "ThrottlingException" in text else "busy"
    if status in _BY_STATUS:
        return _BY_STATUS[status]
    if 500 <= status < 600:
        return "server"
    if 400 <= status < 500:
        return "rejected"
    return "bad_reply"  # a redirect (never followed) or a 2xx that is not 200


def _answer(raw):
    try:
        data = json.loads(raw)
        content = data["output"]["message"]["content"]
        if not isinstance(content, list):
            raise TypeError("content")
        text, tool_uses = [], []
        for block in content:
            if not isinstance(block, dict):
                continue  # a block kind this client does not use (reasoning, images, ...) is skipped, not guessed at
            if "text" in block:
                if not isinstance(block["text"], str):
                    raise TypeError("text")
                text.append(block["text"])
            elif "toolUse" in block:
                use = block["toolUse"]
                call = (use["toolUseId"], use["name"], use["input"])
                if not (isinstance(call[0], str) and isinstance(call[1], str) and isinstance(call[2], dict)):
                    raise TypeError("toolUse")
                tool_uses.append(call)
        stop = data.get("stopReason")
        usage = data.get("usage")
        if not isinstance(usage, dict):
            usage = {}
        return Answer("".join(text), stop if isinstance(stop, str) else "", {k: _count(usage.get(k)) for k in _USAGE}, tuple(tool_uses))
    except (ValueError, KeyError, TypeError, RecursionError):
        raise GatewayError("bad_reply", 200) from None
