"""A local demo for the voice control, the counter sheet link, the what-if panel, the gathering list and the case copilot, started with: python -m extras.demo_server

Serves each control's own files (an allow-list, nothing else from disk), the real voice routes with a fake speech
service behind them, the real sheet routes answering from the three stored fixture cases, and the real copilot route
with a stand-in model and the stored cases as its rules. The what-if page and the gathering list need no route: they
answer from the same stored samples. Nothing leaves this machine, no key is read and no spend is booked.
The pages cannot be opened straight from disk: browsers refuse ES modules loaded from file://.
"""
import json
import re
import tempfile
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse

from contract.fixtures import FIXTURES, NoFixture, fixture_route
from extras import copilot, counter_sheet
from extras.copilot.model import ToolCall, Turn
from extras.copilot.tools import TOOL_NAME
from extras.voice import build

STATIC = Path(__file__).resolve().parents[1] / "static" / "extras" / "voice"
SHEET_STATIC = STATIC.parent / "counter_sheet"
WHATIF_STATIC = STATIC.parent / "whatif"
GATHER_STATIC = STATIC.parent / "gather"
COPILOT_STATIC = STATIC.parent / "copilot"
HOST, PORT = "127.0.0.1", 8765
PAGE = "/static/extras/voice/demo.html"
SHEET_PAGE = "/static/extras/counter_sheet/demo.html"
WHATIF_PAGE = "/static/extras/whatif/demo.html"
GATHER_PAGE = "/static/extras/gather/demo.html"
COPILOT_PAGE = "/static/extras/copilot/demo.html"

NAME = re.compile(r"[a-z0-9-]+\.(js|css|html)")
TYPES = {"js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "html": "text/html; charset=utf-8"}

# Invented sentences. The Hindi one has not been read by a Hindi speaker yet.
SAMPLES = {
    "hi": "पापा गुज़र गए। एसबीआई और एचडीएफसी में खाता है। नॉमिनी नहीं है।",
    "en": "My father has passed away. He had accounts at two banks, and no nominee.",
}

# The page may load only its own files and talk only to its own server. The microphone is allowed for this origin
# (the sheet page gets that permission too; it has no script, so it cannot use it).
HEADERS = {
    b"x-content-type-options": b"nosniff",
    b"referrer-policy": b"no-referrer",
    b"cache-control": b"no-store",
    b"permissions-policy": b"microphone=(self)",
    b"content-security-policy": (
        b"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; media-src 'none'; "
        b"base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    ),
}
# The sheet link's demo page holds a form that posts to this same origin, so its files alone may submit one.
SHEET_FILES_CSP = HEADERS[b"content-security-policy"].decode().replace("form-action 'none'", "form-action 'self'")


class DemoTranscriber:
    """Stands in for the speech service: one fixed sentence per language, whatever was said."""

    def transcribe(self, wav, lang):
        return SAMPLES[lang]


def demo_route(case):
    """The rules the copilot demo has: the three stored answers, and one invented one, so that a question has something to change.
    Assuming a will in the first stored case drops one SBI route. Any other case has no answer (NoFixture)."""
    base, result = FIXTURES["two_banks_no_nominee"]
    if case != base.model_copy(update={"will": "yes"}):
        return fixture_route(case)
    out = result.model_copy(deep=True)
    plan = next(p for p in out.plans if p.account_id == "sbi-savings")
    plan.branches = [b for b in plan.branches if b.route != "legal_heir_above_limit"]
    return out


WILL = re.compile(r"\b(a|the) will\b", re.I)
WILL_SAID = "In this demo, which uses made-up rules, assuming a will drops one route for the SBI savings account."
WILL_NOT_KNOWN = "This demo model only knows how to answer a question that assumes a will."


class DemoCopilotModel:
    """Stands in for the language model: a question that assumes a will becomes the one tool call the demo rules can answer, and
    what comes back is described in one fixed sentence. Any other question gets no tool call. It keeps nothing between calls,
    so concurrent requests cannot disturb each other."""

    def next_turn(self, system, messages, tools, max_tokens):
        if messages[-1].role == "tool":
            return Turn(WILL_SAID)
        question = json.loads(messages[0].text)["question"]
        if WILL.search(question) or "वसीयत" in question:
            return Turn(tool_calls=(ToolCall("demo-1", TOOL_NAME, {"will": "yes"}),))
        return Turn(WILL_NOT_KNOWN)


class SecurityHeaders:
    """Adds the headers above to every response that does not already carry them (the sheet page brings its own
    stricter policy, and keeps it). Pure ASGI, so it never touches a request body."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def with_headers(message):
            if message["type"] == "http.response.start":
                own = {key.lower() for key, _ in message["headers"]}
                missing = [(key, value) for key, value in HEADERS.items() if key not in own]
                message = {**message, "headers": [*message["headers"], *missing]}
            await send(message)

        await self.app(scope, receive, with_headers)


def serve_files(app, prefix, folder, headers=None):
    """GET {prefix}/{name} for the files in `folder` whose names pass the allow-list; anything else is a 404."""

    @app.get(prefix + "/{name}")
    def static_file(name: str):
        path = Path(folder) / name
        if not NAME.fullmatch(name) or not path.is_file():
            raise HTTPException(404)
        return FileResponse(path, media_type=TYPES[name.rsplit(".", 1)[1]], headers=headers)


def create_app(ledger_path, static_dir=STATIC, transcriber=None, sheet_static_dir=SHEET_STATIC, whatif_static_dir=WHATIF_STATIC,
               gather_static_dir=GATHER_STATIC, copilot_static_dir=COPILOT_STATIC, sheet_status=None):
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, redirect_slashes=False)
    app.add_middleware(SecurityHeaders)
    env = {"FEATURE_VOICE": "1", "VOICE_LEDGER_PATH": str(ledger_path)}
    app.include_router(build(env, DemoTranscriber() if transcriber is None else transcriber))
    app.include_router(counter_sheet.build({"FEATURE_COUNTER_SHEET": "1"}, fixture_route, status=sheet_status))  # sheet_status: a daily read for the sheets (none by default)
    # The default limit (6 questions a minute) is for the public site; a demo visitor and the browser tests ask far more often.
    limits = {"FEATURE_COPILOT": "1", "COPILOT_PER_IP_PER_MIN": "600", "COPILOT_GLOBAL_PER_MIN": "600"}
    app.include_router(copilot.build(limits, demo_route, DemoCopilotModel(), no_route=(NoFixture,)))

    @app.get("/")
    def home():
        return RedirectResponse(PAGE)

    @app.get("/demo/fixtures.json")
    def fixtures():
        """The stored cases and their answers, for the sheet link's demo page to pick from."""
        return JSONResponse({name: {"case": case.model_dump(mode="json"), "result": result.model_dump(mode="json")}
                             for name, (case, result) in FIXTURES.items()})

    serve_files(app, "/static/extras/voice", static_dir)
    serve_files(app, "/static/extras/counter_sheet", sheet_static_dir, {"Content-Security-Policy": SHEET_FILES_CSP})
    serve_files(app, "/static/extras/whatif", whatif_static_dir)
    serve_files(app, "/static/extras/gather", gather_static_dir)
    serve_files(app, "/static/extras/copilot", copilot_static_dir)
    return app


def main():
    import uvicorn

    with tempfile.TemporaryDirectory(prefix="demo-") as folder:
        print(f"Voice input demo:        http://{HOST}:{PORT}{PAGE}")
        print(f"Counter sheet link demo: http://{HOST}:{PORT}{SHEET_PAGE}")
        print(f"What-if panel demo:      http://{HOST}:{PORT}{WHATIF_PAGE}")
        print(f"Gather list demo:        http://{HOST}:{PORT}{GATHER_PAGE}")
        print(f"Case copilot demo:       http://{HOST}:{PORT}{COPILOT_PAGE}   (Ctrl+C to stop)")
        uvicorn.run(create_app(Path(folder) / "ledger.json"), host=HOST, port=PORT, log_level="warning")


if __name__ == "__main__":
    main()
