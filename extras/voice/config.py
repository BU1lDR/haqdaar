"""Voice settings from the environment. Anything unusable raises ConfigError and the caller keeps voice off."""
import re
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path

FLAG = "FEATURE_VOICE"
MAX_LIMIT_MICRO = 100_000_000  # $100: a typo or a bad deploy cannot lift the spend limit past this


class ConfigError(Exception):
    """The message names the setting and never its value."""


@dataclass(frozen=True)
class VoiceConfig:
    ledger_path: Path
    limit_micro: int = 10_000_000  # $10
    per_ip_per_min: int = 5
    global_per_min: int = 30
    status_per_min: int = 60
    timeout_s: int = 30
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


def _limit_micro(environ):
    raw = _setting(environ, "VOICE_LIMIT_USD")
    if raw is None:
        return VoiceConfig.limit_micro
    if not re.fullmatch(r"[0-9]{1,3}(\.[0-9]{1,6})?", raw):
        raise ConfigError("VOICE_LIMIT_USD must be a plain amount in dollars with at most 6 decimals, like 10 or 2.5")
    micro = int(Decimal(raw) * 1_000_000)  # at most 6 decimals, so this is exact
    if not 0 < micro <= MAX_LIMIT_MICRO:
        raise ConfigError("VOICE_LIMIT_USD must be above 0 and at most 100")
    return micro


def load(environ) -> VoiceConfig:
    raw = _setting(environ, "VOICE_LEDGER_PATH")
    if raw is None:
        raise ConfigError("VOICE_LEDGER_PATH is required")
    path = Path(raw)
    if not path.is_absolute():
        raise ConfigError("VOICE_LEDGER_PATH must be an absolute path")
    if not path.parent.is_dir():
        raise ConfigError("VOICE_LEDGER_PATH must be in a directory that exists")
    d = VoiceConfig(path)
    return VoiceConfig(
        ledger_path=path,
        limit_micro=_limit_micro(environ),
        per_ip_per_min=_whole(environ, "VOICE_PER_IP_PER_MIN", d.per_ip_per_min, 1, 1000),
        global_per_min=_whole(environ, "VOICE_GLOBAL_PER_MIN", d.global_per_min, 1, 1000),
        status_per_min=_whole(environ, "VOICE_STATUS_PER_MIN", d.status_per_min, 1, 1000),
        timeout_s=_whole(environ, "VOICE_TIMEOUT_S", d.timeout_s, 1, 120),
        trusted_hops=_whole(environ, "VOICE_TRUSTED_PROXY_HOPS", d.trusted_hops, 0, 5),
    )
