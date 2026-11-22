"""Counter-sheet settings from the environment. Anything unusable raises ConfigError and the caller keeps the sheet off.

The helpers repeat the rules in extras/voice/config.py on purpose: two copies are cheaper than a shared module
until a third extra needs them."""
import re
from dataclasses import dataclass

FLAG = "FEATURE_COUNTER_SHEET"


class ConfigError(Exception):
    """The message names the setting and never its value."""


@dataclass(frozen=True)
class SheetConfig:
    per_ip_per_min: int = 30
    trusted_hops: int = 0  # how many proxies in front of the app may be believed about the client address


def flag_on(environ) -> bool:
    return environ.get(FLAG, "").strip().lower() in ("1", "true")


def _setting(environ, name):
    """The trimmed value, or None when unset or blank."""
    return (environ.get(name) or "").strip() or None


def _whole(environ, name, default, low, high):
    raw = _setting(environ, name)
    if raw is None:
        return default
    if not re.fullmatch(r"[0-9]{1,6}", raw) or not low <= int(raw) <= high:  # [0-9], not \d: no other scripts' digits
        raise ConfigError(f"{name} must be a whole number from {low} to {high}")
    return int(raw)


def load(environ) -> SheetConfig:
    d = SheetConfig()
    return SheetConfig(
        per_ip_per_min=_whole(environ, "SHEET_PER_IP_PER_MIN", d.per_ip_per_min, 1, 1000),
        trusted_hops=_whole(environ, "SHEET_TRUSTED_PROXY_HOPS", d.trusted_hops, 0, 5),
    )
