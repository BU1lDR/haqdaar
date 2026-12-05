"""The page's files, and the headers every answer carries."""
import functools
import hashlib
import json
import re
from pathlib import Path

from fastapi import APIRouter, FastAPI, HTTPException, Request
from fastapi.responses import Response
from starlette.datastructures import MutableHeaders

STATIC = Path(__file__).resolve().parent.parent / "static"
WORKER = Path(__file__).resolve().parent / "sw.js"  # the browser's copy of the page's files: outside STATIC, so the unfinished file is never served as a file
PAGES = {"index.html": "/", "privacy.html": "/privacy"}  # the two pages, at the addresses people use

# Set by hand: this machine's own table maps .js to application/javascript, and another host's may differ again.
TYPES = {"html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
         "svg": "image/svg+xml", "webp": "image/webp"}
# Every name that can be served: lowercase, bounded, no dots but the one before the extension, no slashes but those
# around the folder of an extra. Anything else is not looked up on disk at all.
FILE = re.compile(r"(?:extras/(?P<extra>[a-z_]+)/)?(?P<stem>[a-z0-9-]{1,64})\.(?P<ext>html|js|css|svg|webp)")

# The comments of the page's own files are for whoever reads the repository; on the wire they were over a quarter of the page's own files (3 Dec 2026), and a phone on a slow
# connection pays for each byte. So a script goes out without the lines that hold only a // comment, and a stylesheet without its /* */ comments; the file on disk is not touched.
# ponytail: nothing is parsed. The cut is right while no template literal runs over a line end and no string or url() holds "/*", and app/test_shrink.py checks that of every file
# (and that each shrunk script still parses). A comment that follows code on its line, and a /* */ in a script, are sent as they are.
JS_COMMENT_LINES = re.compile(rb"^[ \t]*//[^\n]*\n", re.M)
CSS_COMMENT_LINES = re.compile(rb"^[ \t]*/\*(?:(?!\*/).)*\*/[ \t]*\r?\n", re.M | re.S)  # (?!\*/): a comment ends at the first */, never at a later one
CSS_COMMENTS = re.compile(rb"[ \t]*/\*(?:(?!\*/).)*\*/", re.S)


@functools.lru_cache(maxsize=256)  # the same bytes are asked for again on each visit and by the worker's version
def shrunk(ext: str, body: bytes) -> bytes:
    """What goes over the wire for a file of this kind."""
    if ext == "js":
        return JS_COMMENT_LINES.sub(b"", body)
    if ext == "css":
        return CSS_COMMENTS.sub(b"", CSS_COMMENT_LINES.sub(b"", body))
    return body


def shipped(path: Path) -> bytes:
    """The bytes the server sends for this file under the page's folder: what the tag and the worker's version are made from as well."""
    return shrunk(path.suffix[1:], path.read_bytes())

# Every script, style, image, font and request comes from this server alone; the page is never framed; the microphone is
# left at its default (this page only), what the page never uses is off.
HEADERS = {
    "Content-Security-Policy": "default-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), geolocation=(), payment=(), usb=()",
    "Cache-Control": "no-store",
}


class SecurityHeaders:
    """Adds each header of HEADERS to every answer that does not carry it yet: a route may set its own (the counter sheet
    has a stricter policy)."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def add(message):
            if message["type"] == "http.response.start":
                message.setdefault("headers", [])
                headers = MutableHeaders(scope=message)
                for name, value in HEADERS.items():
                    headers.setdefault(name, value)
            await send(message)

        await self.app(scope, receive, add)


class HeadAsGet:
    """FastAPI (unlike Starlette) answers a route made for GET to GET alone, and turns a HEAD away with a 405: a link check, `curl -I`
    and some uptime monitors send HEAD. Here a HEAD is looked up as the GET it stands for; uvicorn drops the body of the answer itself."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["method"] == "HEAD":
            scope = {**scope, "method": "GET"}
        await self.app(scope, receive, send)


class App(FastAPI):
    """The headers go outside the whole stack, so even Starlette's own answer to an over-long body carries them."""

    def build_middleware_stack(self):
        return SecurityHeaders(HeadAsGet(super().build_middleware_stack()))


def holds(request, tag) -> bool:
    """True when the browser's If-None-Match names this tag (or is *): it already has this file, whole. Tags are compared weakly (a W/ is ignored)."""
    sent = [t.strip().removeprefix("W/") for t in request.headers.get("if-none-match", "").split(",")]
    return "*" in sent or tag.removeprefix("W/") in sent


def served(name, on) -> bool:
    """True when `name` (as it is under the page's folder, with slashes) is a file this server answers for; `on` holds the extras' switches."""
    m = FILE.fullmatch(name)
    return bool(m) and m["stem"] != "demo" and not (m["extra"] and not on.get(m["extra"]))  # an extra's own demo page is not ours to serve


def pages(static_dir, on) -> APIRouter:
    """`/`, `/sw.js` and `/static/...`. `on` is the dict of the extras' switches that /api/features reports, shared, not copied:
    an extra's files open only while its flag is true, and a flag turned off later closes them at once."""
    router = APIRouter()

    def serve(name, request):
        if not served(name, on):
            raise HTTPException(404)
        m = FILE.fullmatch(name)
        path = Path(static_dir) / name
        if not path.is_file():  # a folder, a missing file, a device name on Windows
            raise HTTPException(404)
        # Checked each visit (no-cache) with a weak tag made from the bytes, so a browser that holds the file is told "not changed" in a few hundred bytes. The tag is weak
        # because the same words go out packed or not (main.py packs the large answers).
        # ponytail: the whole file is read on every request, for the tag; the files are small (the largest 45 KB), so read and hash cost a fraction of a millisecond
        body = shipped(path)
        headers = {"Cache-Control": "no-cache", "ETag": 'W/"%s"' % hashlib.sha256(body).hexdigest()[:20]}
        if holds(request, headers["ETag"]):
            return Response(status_code=304, headers=headers)
        return Response(body, media_type=TYPES[m["ext"]], headers=headers)

    @router.get("/")
    def index(request: Request):
        return serve("index.html", request)

    @router.get("/privacy")  # the page reads its own language from ?lang=: the server sends the same file for every query
    def privacy(request: Request):
        return serve("privacy.html", request)

    @router.get("/sw.js")  # the browser checks this script on each visit; when its bytes differ, the copy of the files is made again
    def worker():
        # The files to keep are those `serve` answers for right now, so every address in the list is one that answers 200 (a 404 would fail the worker's install). The version is made
        # from their names and bytes: it changes when any of them does, and then only.
        # ponytail: every kept file is read on each request (about 300 KB, a few milliseconds); a visit asks once, and a stat-based cache is more code than the cost
        root = Path(static_dir)
        found = [p.relative_to(root).as_posix() for p in (*root.glob("*"), *root.glob("extras/*/*")) if p.is_file()]
        # The rendered pictures (art-*.webp) are asked for when a screen shows them and are never kept: kept, the worker would fetch all four at install, 29 KB a first visit does not need.
        names = sorted((n for n in found if served(n, on) and not n.endswith(".webp")), key=lambda n: (n not in PAGES, n))
        version = hashlib.sha256()
        for n in names:
            version.update(n.encode() + b"\0" + shipped(root / n) + b"\0")
        head = "const VERSION = %s;\nconst FILES = %s;\n" % (json.dumps(version.hexdigest()[:16]), json.dumps([PAGES.get(n, "/static/" + n) for n in names]))
        return Response(head + WORKER.read_text(encoding="utf-8"), media_type=TYPES["js"], headers={"Cache-Control": "no-cache"})

    @router.get("/static/{name:path}")
    def file(name: str, request: Request):
        return serve(name, request)

    return router
