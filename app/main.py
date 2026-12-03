"""The endpoints. `route` and `client` are passed in, so a test (and later the extras) can stand in for the engine and the model."""
import os

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict
from starlette.middleware.gzip import GZipMiddleware

import decode
import engine
import qa
from app import limits, web
from app.errors import CatchAll, error, log, log_failure
from app.mount import mount
from contract.docinfo import DOC_INFO
from contract.models import Bank, Case, RouteFn
from intake import Draft, Incomplete, Rejected, extract, missing, to_case

MAX_BODY = 131_072  # bytes: about 2.5 times the widest card the page can send (a test builds that card)

# The extras' switches (contract README, "Hooking an extra in"): the variable that turns each one on.
SWITCHES = {"voice": "FEATURE_VOICE", "counter_sheet": "FEATURE_COUNTER_SHEET", "whatif": "FEATURE_WHATIF",
            "gather": "FEATURE_GATHER", "copilot": "FEATURE_COPILOT"}

# What FastAPI itself raises, as (status to send, slug): a body it cannot read, a body over the cap that arrived in chunks,
# an unknown path, a wrong method.
HTTP_ERRORS = {400: (422, "invalid_request"), 404: (404, "not_found"), 405: (405, "method_not_allowed"),
               413: (413, "too_large")}


class IntakeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str


class AskIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question: str


class DecodeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    letter: str
    bank: Bank


def create_app(route: RouteFn = engine.route, client=None, qa_client=None, environ=os.environ, static_dir=web.STATIC,
               transcriber=None, copilot_model=None, ai_ok=lambda: True, decode_client=None, watch=None, checks=None) -> FastAPI:
    """`client` / `qa_client` / `decode_client` None means no model is set up: /api/features says so and /api/intake, /api/ask
    and /api/decode answer 503. `ai_ok` tells whether the model can still be reached: the gateway switches itself off for good
    on some failures. /api/intake, /api/ask, /api/decode and the copilot share the allowances on calls to the model: a minute's and a day's for each address, and
    a day's for the whole site (MODEL_PER_IP_PER_MIN, MODEL_PER_IP_PER_DAY, MODEL_PER_DAY, MODEL_TRUSTED_PROXY_HOPS in `environ`).
    Voice has day allowances of its own (VOICE_PER_IP_PER_DAY, VOICE_PER_DAY; the extra keeps minute caps only). Voice and the
    copilot count addresses behind a proxy as the core does, unless they have a proxy count of their own.
    A setting that cannot be used raises limits.ConfigError.
    The endpoints are plain functions, so FastAPI runs them in worker threads: `route`, `client` and `qa_client` must be
    safe to call at the same time. `environ` holds the extras' switches, read once here; `static_dir` holds the page.
    `transcriber` and `copilot_model` are the extras' paid services: None means voice builds its own from the speech
    settings in `environ` (or stays off), and the copilot stays off. `watch` is the page watch (app/watch.py): None means there is no
    /api/freshness (a 404, like any unknown path) and the page shows no freshness line. `checks` is the daily read of the sources
    (app/readcheck.py): None means there is no /api/checks (/api/features says so, and the page shows no stamps and does not ask)."""
    on = {name: environ.get(var, "").strip().lower() in ("1", "true") for name, var in SWITCHES.items()}
    cap = limits.Allowance.from_environ(environ)
    environ = limits.with_hops(environ)  # the extras count addresses as the core does, unless they have a setting of their own
    voice_cap = limits.Allowance.for_voice(environ)

    def too_many(request):  # None while the address and the site are within their allowances (the request is then counted)
        wait, which = cap.wait(request)
        if not wait:
            return None
        log.warning("turned away: %s", which)  # which limit and nothing else: the log shows abuse, or the site's day running out, and holds no one's details
        return error(429, "rate_limited" if which == "minute" else "daily_limit", headers={"Retry-After": str(wait)})

    # No docs page, no redirects. A body is read as JSON only when sent as application/json (a cross-site form cannot send
    # that), and one over MAX_BODY is turned away unread.
    app = web.App(docs_url=None, redoc_url=None, openapi_url=None, redirect_slashes=False,
                  strict_content_type=True, max_body_size=MAX_BODY)
    # Every answer over 1,000 bytes goes packed to a browser that takes gzip (a plan is 50 KB of text that packs to 4): added first, so inside CatchAll, which then sees an answer
    # begin only when it really has. Nothing in an answer is secret (no cookie, no token), so packing it gives nothing to an attacker who can see its length.
    app.add_middleware(GZipMiddleware, minimum_size=1000)
    app.add_middleware(CatchAll)
    app.include_router(web.pages(static_dir, on))
    mount(app, on, environ, route, transcriber, copilot_model, caps={"voice": voice_cap, "copilot": cap}, checks=checks)

    @app.exception_handler(RequestValidationError)
    async def invalid(request, exc):  # FastAPI's own reply echoes the input
        return error(422, "invalid_request")

    async def http_error(request, exc):
        status, slug = HTTP_ERRORS[exc.status_code]
        return error(status, slug, headers=exc.headers)  # a 405 keeps its Allow header

    for code in HTTP_ERRORS:
        app.add_exception_handler(code, http_error)

    @app.get("/api/features")
    def features():
        live = ai_ok()
        return {**on, "copilot": on["copilot"] and live, "intake": client is not None and live, "ask": qa_client is not None and live,
                "decode": decode_client is not None and live, "freshness": watch is not None, "checks": checks is not None}

    if watch is not None:
        @app.get("/api/freshness")
        def freshness():  # a state and dates per bank; a bank with no claim is left out (see app/watch.py)
            return {"banks": watch.status()}

    if checks is not None:
        @app.get("/api/checks")
        def source_checks():  # when each source's words were last found again, and what was looked at by hand; from memory, never from Olostep
            return checks.status()

    @app.get("/api/doc-info")
    def doc_info():  # a .json file cannot be served from static/, so the page gets the document labels here
        return JSONResponse({key: info.model_dump(mode="json") for key, info in DOC_INFO.items()})

    @app.post("/api/route")
    def post_route(case: Case):
        try:
            return JSONResponse(route(case).model_dump(mode="json"))
        except engine.Unsupported as e:
            return error(422, "not_covered", str(e))

    @app.post("/api/case")
    def post_case(draft: Draft):
        try:
            return JSONResponse(to_case(draft).model_dump(mode="json"))
        except Incomplete as e:
            return error(422, "incomplete", pointers=e.pointers)

    @app.post("/api/intake")
    def post_intake(body: IntakeIn, request: Request):
        if client is None or not ai_ok():
            return error(503, "intake_unavailable")
        if refused := too_many(request):
            return refused
        try:
            draft = extract(body.text, client)
        except Rejected as e:
            return error(422, "rejected", reason=e.reason)
        except Exception as e:  # the reply stayed unusable or the model's service failed: either way the card is filled by hand
            log_failure(e)
            return error(502, "intake_failed")
        return JSONResponse({"draft": draft.model_dump(mode="json"), "missing": missing(draft)})

    @app.post("/api/ask")
    def post_ask(body: AskIn, request: Request):  # an empty `passages` is the answer "the documents do not say", not an error
        if qa_client is None or not ai_ok():
            return error(503, "ask_unavailable")
        if refused := too_many(request):
            return refused
        try:
            return JSONResponse(qa.answer(body.question, qa_client).model_dump(mode="json"))
        except Rejected as e:
            return error(422, "rejected", reason=e.reason)
        except Exception as e:  # the reply stayed unusable or the model's service failed
            log_failure(e)
            return error(502, "ask_failed")

    @app.post("/api/decode")
    def post_decode(body: DecodeIn, request: Request):  # no requests in the answer means the letter asks for nothing: not an error
        if decode_client is None or not ai_ok():
            return error(503, "decode_unavailable")
        if refused := too_many(request):
            return refused
        try:
            return JSONResponse(decode.read(body.letter, body.bank, decode_client).model_dump(mode="json"))
        except Rejected as e:
            return error(422, "rejected", reason=e.reason)
        except Exception as e:  # the reply stayed unusable or the model's service failed
            log_failure(e)
            return error(502, "decode_failed")

    return app
