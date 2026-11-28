"""The port between the copilot's loop and whatever answers for the model, and a stand-in that plays a script.

The port is one blocking call, `next_turn(system, messages, tools, max_tokens)`, with plain data both ways. Nothing here calls a
model: core writes the adapter for the real one, and `ScriptedModel` plays a fixed script for the tests, the demo page and core's
own tests. The adapter turns `tools` into its provider's shape, decodes the provider's tool arguments into plain objects, and raises
`ModelUnavailable` when it cannot answer, which includes a budget that is used up. The copilot keeps no spend ledger of its own."""
import copy
from dataclasses import dataclass
from typing import Protocol, runtime_checkable

ROLES = ("user", "assistant", "tool")


def _text(value, what):
    if not isinstance(value, str):
        raise ValueError(f"{what} must be text")


def _calls(value):
    if not isinstance(value, (list, tuple)) or not all(isinstance(c, ToolCall) for c in value):
        raise ValueError("tool_calls must be a list of ToolCall")
    return tuple(value)  # a tuple, so that equal turns and messages compare equal


@dataclass(frozen=True)
class ToolCall:
    """One tool call the model asked for. `arguments` is whatever the model sent, already decoded: the tool checks it."""

    id: str
    name: str
    arguments: object

    def __post_init__(self):
        for what in ("id", "name"):
            value = getattr(self, what)
            if not isinstance(value, str) or not value:
                raise ValueError(f"a tool call needs a {what} that is non-empty text")


@dataclass(frozen=True)
class Turn:
    """What the model said in one turn: text, tool calls, or both. No tool calls means the turn is its last word."""

    text: str = ""
    tool_calls: tuple = ()

    def __post_init__(self):
        _text(self.text, "text")
        object.__setattr__(self, "tool_calls", _calls(self.tool_calls))


@dataclass(frozen=True)
class Message:
    """One message of the conversation sent to the model. A tool message answers one call, by its id."""

    role: str
    text: str = ""
    tool_calls: tuple = ()
    tool_call_id: str | None = None

    def __post_init__(self):
        if self.role not in ROLES:
            raise ValueError("role must be user, assistant or tool")
        _text(self.text, "text")
        object.__setattr__(self, "tool_calls", _calls(self.tool_calls))
        if self.tool_calls and self.role != "assistant":
            raise ValueError("only an assistant message holds tool calls")
        if self.role == "tool":
            if not isinstance(self.tool_call_id, str) or not self.tool_call_id:
                raise ValueError("a tool message must name the call it answers")
        elif self.tool_call_id is not None:
            raise ValueError("only a tool message names a call")


class ModelUnavailable(Exception):
    """Anything that means the model cannot answer now. The message must not hold the question or the case."""


@runtime_checkable
class Model(Protocol):
    def next_turn(self, system, messages, tools, max_tokens):
        """One blocking call. `messages` is a list of `Message`, `tools` a list of {"name", "description", "input_schema"}
        dicts. Returns a `Turn`; raises `ModelUnavailable` when the model cannot answer."""


@dataclass(frozen=True)
class Call:
    """What a `ScriptedModel` was asked, as it was asked."""

    system: str
    messages: tuple
    tools: list
    max_tokens: int


class ScriptedModel:
    """Plays a fixed script, one entry for each call: a `Turn` is returned, an exception instance is raised. Asking for more than
    the script holds is an `AssertionError`, so a test that expects fewer calls fails loudly. Every call is recorded in `calls`,
    including the one that finds the script empty and those that raise."""

    # ponytail: not thread-safe, one request at a time; a test that runs requests side by side needs a script for each
    def __init__(self, script):
        script = list(script)
        if not all(isinstance(step, (Turn, Exception)) for step in script):
            raise ValueError("a script holds turns and exception instances")
        self.script = script
        self.calls = []

    def next_turn(self, system, messages, tools, max_tokens):
        self.calls.append(Call(system, tuple(messages), copy.deepcopy(tools), max_tokens))
        if len(self.calls) > len(self.script):
            raise AssertionError("script exhausted")
        step = self.script[len(self.calls) - 1]
        if isinstance(step, Exception):
            raise step
        return step
