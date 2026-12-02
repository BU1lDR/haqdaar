"""One shape for every refusal: {"error": slug, "message": fixed English text, ...extras}. Nothing the user sent comes back."""
import logging
from pathlib import Path

from fastapi.responses import JSONResponse
from starlette.middleware.body_limit import _RequestBodyLimitResponseSent  # private to the pinned Starlette: a rename fails here, loudly

log = logging.getLogger("app")

# The page shows its own English and Hindi text per slug; `message` is the plain fallback. "not_covered" has none here:
# its message is the engine's own.
MESSAGES = {
    "invalid_request": "The request is not in the shape this service accepts.",
    "too_large": "The request is too large.",
    "not_found": "There is nothing at this address.",
    "method_not_allowed": "This address does not accept that method.",
    "incomplete": "The card still needs an answer for each item listed.",
    "rejected": "This text was not accepted for reading.",
    "intake_unavailable": "Reading text is switched off. Fill the card by hand.",
    "intake_failed": "The text could not be read. Fill the card by hand.",
    "ask_unavailable": "Answering questions is switched off.",
    "ask_failed": "The question could not be answered. Try again later.",
    "decode_unavailable": "Reading letters is switched off.",
    "decode_failed": "The letter could not be read. Try again later.",
    "rate_limited": "Too many requests from this address. Wait a little and try again.",
    "daily_limit": "The limit for reading text and answering questions has been reached for today. Try again tomorrow.",
    "server_error": "Something went wrong on our side.",
}


def error(status, slug, message=None, headers=None, **extra):
    return JSONResponse({"error": slug, "message": MESSAGES[slug] if message is None else message, **extra}, status, headers)


def log_failure(e):
    """Log what failed and where, never the exception's message: it can carry what the user typed."""
    tb = e.__traceback__
    while tb.tb_next:
        tb = tb.tb_next
    log.error("%s at %s:%d", type(e).__name__, Path(tb.tb_frame.f_code.co_filename).name, tb.tb_lineno)


class CatchAll:
    """Whatever breaks becomes the one plain 500 and a log line without the exception's message."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        started = False

        async def watch(message):
            nonlocal started
            started = started or message["type"] == "http.response.start"
            await send(message)

        try:
            await self.app(scope, receive, watch)
        except _RequestBodyLimitResponseSent:  # Starlette has sent its own 413 and is unwinding the app: not a failure
            raise
        except Exception as e:  # not BaseException: a cancellation or an exit is not a failure of the application
            log_failure(e)
            if not started:  # once the answer has begun there is nothing more to say; the server closes the connection
                await error(500, "server_error")(scope, receive, send)
