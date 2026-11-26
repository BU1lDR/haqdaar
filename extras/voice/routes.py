"""The two voice endpoints. Requests are checked in a fixed order, the worst-case cost is booked before the paid call,
and nothing about the audio or the transcript is logged."""
import asyncio
import logging
import re

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from extras.limiter import RateLimiter, client_key

from .audio import MAX_BYTES, MAX_SECONDS, AudioError, parse_wav
from .ledger import Ledger, Refused, worst_case_micro
from .transcribe import BudgetExhausted

log = logging.getLogger(__name__)

LANGS = ("hi", "en")
MAX_TRANSCRIPT = 5000  # characters, far more than 60 seconds of speech
NO_STORE = {"Cache-Control": "no-store"}
ERRORS = {  # code: (HTTP status, fixed message). A message never carries a value from the request.
    "bad_request": (400, "The request is not valid."),
    "consent_required": (403, "Consent is required before audio is sent."),
    "bad_audio": (400, "The audio could not be used. Send a mono 16-bit WAV at 16 kHz or 24 kHz."),
    "too_long": (413, f"The recording is longer than {MAX_SECONDS} seconds."),
    "too_large": (413, "The upload is too large."),
    "rate_limited": (429, "Too many requests. Try again shortly."),
    "voice_off": (503, "Voice input is unavailable. Please type instead."),
    "upstream_error": (502, "The speech service gave no usable result. Please try again or type instead."),
}


def clean(text):
    """One line of plain text: control characters become spaces and runs of whitespace collapse.
    Format characters such as the Devanagari joiners stay."""
    return " ".join(re.sub(r"[\x00-\x1f\x7f-\x9f]", " ", text).split())


async def read_body(request, limit):
    """The body, read in pieces. It stops as soon as the limit is passed instead of buffering the rest."""
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > limit:
            raise AudioError("too_large")
    return bytes(body)


def lang_of(request):
    """The language, or None unless the query string is empty or exactly one lang=hi|en."""
    pairs = request.query_params.multi_items()
    if not pairs:
        return "hi"
    return pairs[0][1] if len(pairs) == 1 and pairs[0][0] == "lang" and pairs[0][1] in LANGS else None


def make_router(cfg, transcriber):
    router = APIRouter()
    ledger = Ledger(cfg.ledger_path, cfg.limit_micro)
    per_ip = RateLimiter(cfg.per_ip_per_min)
    overall = RateLimiter(cfg.global_per_min)
    status_per_ip = RateLimiter(cfg.status_per_min)
    full_clip = worst_case_micro(MAX_SECONDS)

    def reply(code, wait=0):
        status, message = ERRORS[code]
        headers = {**NO_STORE, **({"Retry-After": str(wait)} if wait else {})}
        return JSONResponse({"error": {"code": code, "message": message}}, status_code=status, headers=headers)

    @router.get("/api/voice/status")
    async def status_route(request: Request):
        wait = status_per_ip.hit(client_key(request, cfg.trusted_hops))
        if wait:
            return reply("rate_limited", wait)
        return JSONResponse({"enabled": ledger.can_book(full_clip)}, headers=NO_STORE)

    @router.post("/api/voice/transcribe")
    async def transcribe_route(request: Request):
        wait = per_ip.hit(client_key(request, cfg.trusted_hops))  # counts every request, valid or not
        if wait:
            return reply("rate_limited", wait)
        if request.headers.get("x-consent") != "1":
            return reply("consent_required")
        lang = lang_of(request)
        if lang is None:
            return reply("bad_request")
        if request.headers.get("content-type", "").split(";")[0].strip().lower() != "audio/wav":
            return reply("bad_audio")
        try:
            body = await read_body(request, MAX_BYTES)
            wav = parse_wav(body)
        except AudioError as bad:
            return reply(bad.code)
        wait = overall.hit("all")  # only requests that passed every check use up the shared limit
        if wait:
            return reply("rate_limited", wait)
        try:
            # ponytail: a small blocking file write on the event loop (one worker, tiny file); to_thread if it shows in latency.
            ledger.book(worst_case_micro(wav.seconds))
        except Refused as refused:
            log.warning("voice refused by the ledger: %s", refused.reason)
            return reply("voice_off")
        try:
            text = await asyncio.wait_for(asyncio.to_thread(transcriber.transcribe, body, lang), cfg.timeout_s)
        except BudgetExhausted:
            log.error("voice switched off: the speech service reports its budget is used up")
            ledger.switch_off()
            return reply("voice_off")
        except Exception as exc:  # the type name is all that is logged: a message could hold the audio or the transcript
            log.warning("voice upstream failed: %s", type(exc).__name__)
            return reply("upstream_error")
        if not isinstance(text, str) or len(text) > MAX_TRANSCRIPT:
            log.warning("voice upstream returned unusable output")
            return reply("upstream_error")
        return JSONResponse({"transcript": clean(text), "seconds": round(wav.seconds, 2), "lang": lang}, headers=NO_STORE)

    return router
