"""The endpoints. `route` and `client` are passed in, so a test (and later the extras) can stand in for the engine and the model."""
from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict

import engine
from app.errors import CatchAll, error, log_failure
from contract.models import Case, RouteFn
from intake import Draft, Incomplete, Rejected, extract, missing, to_case

MAX_BODY = 131_072  # bytes: about 2.5 times the widest card the page can send (a test builds that card)

# What FastAPI itself raises, as (status to send, slug): a body it cannot read, a body over the cap that arrived in chunks,
# an unknown path, a wrong method.
HTTP_ERRORS = {400: (422, "invalid_request"), 404: (404, "not_found"), 405: (405, "method_not_allowed"),
               413: (413, "too_large")}


class IntakeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str


def create_app(route: RouteFn = engine.route, client=None) -> FastAPI:
    """`client` None means no model is set up: /api/features says so and /api/intake answers 503.
    The endpoints are plain functions, so FastAPI runs them in worker threads: `route` and `client` must be safe to call at
    the same time."""
    # No docs page, no redirects. A body is read as JSON only when sent as application/json (a cross-site form cannot send
    # that), and one over MAX_BODY is turned away unread.
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, redirect_slashes=False,
                  strict_content_type=True, max_body_size=MAX_BODY)
    app.add_middleware(CatchAll)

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
        return {"intake": client is not None}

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
    def post_intake(body: IntakeIn):
        if client is None:
            return error(503, "intake_unavailable")
        try:
            draft = extract(body.text, client)
        except Rejected as e:
            return error(422, "rejected", reason=e.reason)
        except Exception as e:  # the reply stayed unusable or the model's service failed: either way the card is filled by hand
            log_failure(e)
            return error(502, "intake_failed")
        return JSONResponse({"draft": draft.model_dump(mode="json"), "missing": missing(draft)})

    return app
