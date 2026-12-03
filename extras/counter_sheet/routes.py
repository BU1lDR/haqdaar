"""The counter sheet's endpoints: the printable page (POST) and its stylesheet (GET).

The page is made from a Case, not from a CaseResult the browser could have edited: the browser posts its case, the
route function (the engine) answers it, and the renderer turns that answer into HTML. Nothing from the request is
logged or echoed, and the page loads one stylesheet from this router and nothing else."""
import logging
from pathlib import Path
from urllib.parse import parse_qsl

from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response

from contract.fixtures import NoFixture
from contract.models import Case, CaseResult
from extras.limiter import RateLimiter, client_key

from .render import LANGS, STYLE_URL, render_sheet

log = logging.getLogger(__name__)

MAX_BODY = 32_768  # the largest case the contract allows is about 5,500 bytes once form-encoded
CSS_PATH = Path(__file__).resolve().parents[2] / "static" / "extras" / "counter_sheet" / "sheet.css"
FORM_TYPE = "application/x-www-form-urlencoded"

NO_ROUTE = (NoFixture,)  # what the stand-in route function raises for a case it has no stored answer for

NO_STORE = {"Cache-Control": "no-store"}
HARDENING = {"X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", **NO_STORE}
# The page may load its own stylesheet and nothing else: no script, image, font, frame or form.
SHEET_CSP = "default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

ERRORS = {  # code -> (HTTP status, fixed message). A message never carries a value from the request.
    "bad_request": (400, "The request is not valid."),
    "too_large": (413, "The request is too large."),
    "rate_limited": (429, "Too many requests. Try again shortly."),
    "no_route": (422, "No sheet can be made for this case yet."),
    "sheet_failed": (500, "The sheet could not be made. Please try again."),
}


class TooLarge(Exception):
    """The body went past the limit."""


async def read_body(request, limit):
    """The body, read in pieces. It stops as soon as the limit is passed instead of buffering the rest."""
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > limit:
            raise TooLarge
    return bytes(body)


def parse_form(body):
    """(case JSON text, lang) from a body that is exactly `case=...&lang=...` in either order. Anything else is a ValueError."""
    pairs = parse_qsl(body.decode("ascii"), keep_blank_values=True, strict_parsing=True, errors="strict", max_num_fields=2)
    fields = dict(pairs)
    if len(pairs) != 2 or set(fields) != {"case", "lang"} or fields["lang"] not in LANGS:
        raise ValueError("not the expected form")
    return fields["case"], fields["lang"]


def error_classes(named):
    """`named` (one exception class or a tuple of them) as a tuple. Anything else stops start-up with a TypeError."""
    classes = (named,) if isinstance(named, type) else named
    if not isinstance(classes, tuple) or not all(isinstance(c, type) and issubclass(c, Exception) for c in classes):
        raise TypeError("no_route must be an exception class or a tuple of exception classes")
    return classes


def make_router(cfg, route_fn, css_path=CSS_PATH, no_route=NO_ROUTE, status=None):
    """The sheet router. `route_fn` is the engine's one entry point: Case -> CaseResult.

    `no_route` names the error classes that mean "no sourced answer for this case yet" (a fixed 422 reply). Any other
    failure is a 500. The host names the engine's own class, since the extras never import the engine. Do not name a
    broad class such as ValueError: pydantic's ValidationError is one, and a bug would then read as "no route".

    `status` is a function that gives the daily read of the sources (what GET /api/checks sends), or None when the app has none. It is asked
    at each sheet, so the day printed under a clause is the day of the latest check the app holds; a sheet is made without it when it fails.

    The stylesheet is read once, here, so a missing file stops start-up instead of failing on the first request."""
    no_route = error_classes(no_route)
    css = css_path.read_bytes()
    router = APIRouter()
    per_ip = RateLimiter(cfg.per_ip_per_min)

    def reply(code, wait=0):
        status, message = ERRORS[code]
        headers = {**HARDENING, **({"Retry-After": str(wait)} if wait else {})}
        return JSONResponse({"error": {"code": code, "message": message}}, status_code=status, headers=headers)

    @router.get(STYLE_URL)
    async def style():
        # No per-client limit: one small file held in memory. The README lists this as a known limit.
        return Response(css, media_type="text/css", headers=HARDENING)

    @router.post("/api/sheet")
    async def sheet(request: Request):
        wait = per_ip.hit(client_key(request, cfg.trusted_hops))  # counts every request, valid or not
        if wait:
            return reply("rate_limited", wait)
        if request.scope.get("query_string") or request.headers.get("content-type", "").split(";")[0].strip().lower() != FORM_TYPE:
            return reply("bad_request")
        try:
            body = await read_body(request, MAX_BODY)
        except TooLarge:
            return reply("too_large")
        try:
            case_json, lang = parse_form(body)
            case = Case.model_validate_json(case_json)
        except ValueError:  # includes pydantic's ValidationError and every decoding error; nothing from it is passed on
            return reply("bad_request")
        # ponytail: the engine runs on the event loop because it is pure and quick; asyncio.to_thread if it ever does I/O
        try:
            result = route_fn(case)
        except no_route as exc:
            log.info("sheet: the route function has no answer for this case: %s", type(exc).__name__)
            return reply("no_route")
        except Exception as exc:
            log.warning("sheet: the route function failed: %s", type(exc).__name__)
            return reply("sheet_failed")
        if not isinstance(result, CaseResult):
            log.warning("sheet: the route function did not return a CaseResult")
            return reply("sheet_failed")
        checks = None
        if status is not None:
            try:
                checks = status()
            except Exception as exc:  # the daily read is an extra: the sheet is made without it, and only the kind of failure is logged
                log.warning("sheet: the daily read of the sources failed: %s", type(exc).__name__)
        try:
            page = render_sheet(result, lang, checks)
        except Exception as exc:
            log.warning("sheet: the renderer failed: %s", type(exc).__name__)
            return reply("sheet_failed")
        return HTMLResponse(page, headers={**HARDENING, "Content-Security-Policy": SHEET_CSP})

    return router
