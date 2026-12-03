"""The branch counter sheet (row 6): a printable page of the claim route for one case. Behind FEATURE_COUNTER_SHEET.

Core mounts it with `build(os.environ, engine.route, no_route=(engine.Unsupported,))`. Without `no_route`, a case the
engine has no answer for is a 500, not the fixed 422. The exported `router` has no route function, so it has no routes."""
import logging

from fastapi import APIRouter

from .config import FLAG, ConfigError, flag_on, load
from .routes import NO_ROUTE, make_router

log = logging.getLogger(__name__)


def build(environ, route_fn, no_route=NO_ROUTE, status=None):
    """The sheet router: empty unless the flag is on, a route function is wired and the settings are usable.

    `no_route`: the error class (or tuple of them) the route function raises for a case it has no answer for.
    `status`: a function giving the daily read of the sources, so each clause also says the day its file was last checked; None for none."""
    router = APIRouter()
    if not flag_on(environ):
        return router
    if route_fn is None:
        log.error("counter sheet is off: no route function is wired")
        return router
    try:
        cfg = load(environ)
    except ConfigError as err:  # the message names the setting, never its value
        log.error("counter sheet is off: %s", err)
        return router
    return make_router(cfg, route_fn, no_route=no_route, status=status)


# ponytail: empty on purpose. No route function is known at import time, so core calls build(...) with the engine; making a router here
# with build() would log "the sheet is off" at import, beside a sheet that core then switches on.
router = APIRouter()
