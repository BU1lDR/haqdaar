"""Mounts the extras' routers on the core app. An extra is imported only when its switch is on, and it counts as on only
when it really works; one that cannot be loaded or built is switched off alone."""
import importlib
import logging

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


def mount(app, on, environ, route, transcriber=None, copilot_model=None):
    """What-if and the gathering list have no routes: they are on by their switch alone, and nothing is imported for them."""
    makers = {
        "counter_sheet": lambda x: (x.build(environ, route, no_route=NO_ROUTE), None),
        "voice": lambda x: _voice(x, environ, transcriber),
        "copilot": lambda x: (x.build(environ, route, copilot_model, no_route=NO_ROUTE), None),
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
                app.include_router(router, max_body_size=limit)
        except Exception as e:
            on[name] = False
            log.error("the %s extra is off", name)
            log_failure(e)  # type, file and line: never the message, which could hold a setting's value
