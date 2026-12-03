"""Mounts the extras' routers on the core app. An extra is imported only when its switch is on, and it counts as on only
when it really works; one that cannot be loaded or built is switched off alone."""
import importlib
import logging

from fastapi import Depends, HTTPException, Request
from fastapi.responses import JSONResponse

import engine
from app.errors import log_failure

log = logging.getLogger("app")
NO_ROUTE = (engine.Unsupported,)  # the rules' "not covered": each extra answers it with its own refusal


def _voice(x, environ, transcriber):
    from extras.voice.audio import MAX_BYTES  # not at the top: importing it runs the voice package, which only a switch may do
    heard = transcriber if transcriber is not None else x.from_env(environ)
    # A clip is far over the core's own cap (a minute is 2.9 MB). A little above the voice route's own limit, so that an
    # upload just over it still gets the route's own refusal instead of the plain one.
    return x.build(environ, heard), MAX_BYTES + 4096


def capped(name, cap):
    """A dependency that counts every POST to an extra's routes against `cap`, valid or not (a GET, like the voice status check, costs
    nothing and is not counted), and turns away the one that is over it before the extra sees it."""
    def guard(request: Request):
        if request.method == "POST":
            wait, which = cap.wait(request)
            if wait:
                log.warning("turned away: %s %s", name, which)  # the limit and nothing else: no address, nothing sent
                raise HTTPException(429, headers={"Retry-After": str(wait)})
    return guard


async def too_many(request, exc):
    """In the extras' own shape, which their pages read: {"error": {"code", "message"}}. Their page has one text for it, whichever cap."""
    return JSONResponse({"error": {"code": "rate_limited", "message": "Too many requests. Try again later."}}, 429,
                        headers={**exc.headers, "Cache-Control": "no-store"})


def mount(app, on, environ, route, transcriber=None, copilot_model=None, caps=None, checks=None):
    """What-if and the gathering list have no routes: they are on by their switch alone, and nothing is imported for them.
    `caps` maps an extra's name to the allowance its POSTs are counted against (limits.Allowance).
    `checks` is the daily read of the sources (app/readcheck.py) or None: the counter sheet asks its status() at each sheet, so each clause says the day its file was last checked."""
    caps = caps or {}
    status = checks.status if checks is not None else None  # the counter sheet and the copilot's list of days both ask it
    app.add_exception_handler(429, too_many)
    makers = {
        "counter_sheet": lambda x: (x.build(environ, route, no_route=NO_ROUTE, status=status), None),
        "voice": lambda x: _voice(x, environ, transcriber),
        "copilot": lambda x: (x.build(environ, route, copilot_model, no_route=NO_ROUTE, status=status), None),
    }
    for name, make in makers.items():
        if not on[name]:
            continue
        try:
            router, limit = make(importlib.import_module(f"extras.{name}"))
            if not router.routes:  # the extra said why in its own log line: it is not working, so the page must not show it
                on[name] = False
                log.warning("the %s extra built no routes and is off", name)
            else:
                app.include_router(router, max_body_size=limit, dependencies=[Depends(capped(name, caps[name]))] if name in caps else None)
        except Exception as e:
            on[name] = False
            log.error("the %s extra is off", name)
            log_failure(e)  # type, file and line: never the message, which could hold a setting's value
