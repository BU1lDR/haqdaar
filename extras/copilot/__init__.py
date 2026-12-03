"""Row 11, the case copilot. Behind the flag FEATURE_COPILOT.

`build(environ, route_fn, model)` is the host's entry point. It returns the copilot's router, or an empty one when the flag is off or
the setup is unusable; a flag that is on with nothing to run on is logged once, without any value from the environment. The host
passes the engine's route function (Case -> CaseResult) and a model client (the port is in model.py), and names the engine's own
"no sourced answer" error class as `no_route`, since the extras never import the engine. The host may also pass `status`, the
daily read's status (a function that answers at once), and the model is then offered a second tool that lists the day each source was
last checked (freshness.py). The settings are in config.py.
"""
import logging

from fastapi import APIRouter

from .config import FLAG, ConfigError, flag_on, load
from .routes import NO_ROUTE, make_router

log = logging.getLogger(__name__)

# ponytail: empty on purpose. A real router needs the host's route function and model, so it comes from build(); making one here at
# import would log a fault for a feature that simply is not wired yet.
router = APIRouter()


def build(environ, route_fn, model, no_route=NO_ROUTE, status=None):
    """The copilot router for `environ`, or an empty one. A flag that is off is quiet (the normal case). Arguments that cannot work
    (a route function that cannot be called, a model without next_turn, a `no_route` that is not an error class, a `status` that
    cannot be called) are not swallowed:
    make_router raises, so that start-up stops instead of the first question failing."""
    if not flag_on(environ):
        return APIRouter()
    if route_fn is None:
        log.error("copilot is off: no route function is wired")
        return APIRouter()
    if model is None:
        log.error("copilot is off: no model is wired")
        return APIRouter()
    try:
        cfg = load(environ)
    except ConfigError as err:
        log.error("copilot is off: %s", err)
        return APIRouter()
    return make_router(cfg, route_fn, model, no_route=no_route, status=status)
