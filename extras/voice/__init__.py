"""Voice input: the router, its flag and the wiring from the environment."""
import logging
import os

from fastapi import APIRouter

from .config import FLAG, ConfigError, flag_on, load
from .routes import make_router
from .transcribe import from_env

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


# The speech client is made only when voice is on: with the flag off a leftover speech setting must not log anything.
# With the flag on, the router is empty unless the voice settings and all three speech settings are in the process
# environment at import. Making the client opens no connection.
router = build(os.environ, from_env(os.environ) if flag_on(os.environ) else None)
