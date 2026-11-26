"""Copilot settings from the environment. Anything unusable raises ConfigError and the caller keeps the copilot off.

The helpers repeat the rules in extras/counter_sheet/config.py on purpose: three copies are still cheaper than a shared module
until a change to the rules has to be made in all of them at once."""
import re
from dataclasses import dataclass

FLAG = "FEATURE_COPILOT"


class ConfigError(Exception):
    """The message names the setting and never its value."""


@dataclass(frozen=True)
class CopilotConfig:
    per_ip_per_min: int = 6  # each question can cost a model call or several, so far fewer than a page of static answers
    global_per_min: int = 30  # all visitors together; the ceiling on how fast the model's bill can grow
    max_steps: int = 4  # model turns for one question
    max_tool_calls: int = 3  # tool calls for one question, over all its turns
    max_tokens: int = 700  # the most the model may write in one turn
    timeout_s: int = 40  # the whole question, model turns and rule-engine calls together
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


def load(environ) -> CopilotConfig:
    d = CopilotConfig()
    return CopilotConfig(
        per_ip_per_min=_whole(environ, "COPILOT_PER_IP_PER_MIN", d.per_ip_per_min, 1, 1000),
        global_per_min=_whole(environ, "COPILOT_GLOBAL_PER_MIN", d.global_per_min, 1, 1000),
        max_steps=_whole(environ, "COPILOT_MAX_STEPS", d.max_steps, 1, 8),
        max_tool_calls=_whole(environ, "COPILOT_MAX_TOOL_CALLS", d.max_tool_calls, 1, 6),
        max_tokens=_whole(environ, "COPILOT_MAX_TOKENS", d.max_tokens, 100, 4000),
        timeout_s=_whole(environ, "COPILOT_TIMEOUT_S", d.timeout_s, 1, 120),
        trusted_hops=_whole(environ, "COPILOT_TRUSTED_PROXY_HOPS", d.trusted_hops, 0, 5),
    )
