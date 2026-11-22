"""Voice input: the router, its flag and the wiring from the environment."""
import logging
import os

from fastapi import APIRouter

from .config import FLAG, ConfigError, flag_on, load
from .routes import make_router

log = logging.getLogger(__name__)


def build(environ, transcriber):
    """The voice router, or an empty one when the flag is off, no transcriber is wired or the settings are unusable."""
    router = APIRouter()
    if not flag_on(environ):
        return router
    if transcriber is None:
        log.error("voice is off: no transcriber is wired")
        return router
    try:
        cfg = load(environ)
    except ConfigError as err:
        log.error("voice is off: %s", err)  # the message names the setting, never its value
        return router
    return make_router(cfg, transcriber)


router = build(os.environ, None)  # ponytail: stays empty until a live transcriber exists, so no request can book budget for a call that cannot happen
