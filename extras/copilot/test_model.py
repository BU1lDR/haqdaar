"""The port between the copilot's loop and whatever answers for the model, and the stand-in that plays a script.

The port is one blocking call, `next_turn(system, messages, tools, max_tokens)`, with plain data both ways. Nothing in this
module calls a model: core writes the adapter for the real one, and `ScriptedModel` plays a fixed script for the tests, the demo
page and core's own tests."""
import copy
import dataclasses

import pytest

from extras.copilot.model import Call, Message, Model, ModelUnavailable, ScriptedModel, ToolCall, Turn

TOOLS = [{"name": "route", "description": "d", "input_schema": {"type": "object", "properties": {"will": {"type": "string"}}}}]


def call(id="c1", name="route", arguments=None):
    return ToolCall(id, name, {} if arguments is None else arguments)


def ask(model, *messages, system="the system prompt", tools=(), max_tokens=100):
    return model.next_turn(system, list(messages), list(tools), max_tokens)


# ---- ToolCall ---------------------------------------------------------------------------------------------------------

def test_a_tool_call_holds_its_id_its_name_and_the_arguments_as_they_came():
    arguments = {"will": "yes"}
    made = ToolCall("c1", "route", arguments)
    assert (made.id, made.name) == ("c1", "route") and made.arguments is arguments


@pytest.mark.parametrize("arguments", [None, [], "will=yes", 3, {"a": 1}])
def test_a_tool_call_takes_any_arguments_and_leaves_checking_them_to_the_tool(arguments):
    assert ToolCall("c1", "route", arguments).arguments == arguments


@pytest.mark.parametrize("id,name", [("", "route"), (None, "route"), (7, "route"), ("c1", ""), ("c1", None), ("c1", 7)])
def test_a_tool_call_needs_an_id_and_a_name_that_are_text(id, name):
    with pytest.raises(ValueError):
        ToolCall(id, name, {})


# ---- Turn -------------------------------------------------------------------------------------------------------------

def test_a_turn_starts_empty():
    assert (Turn().text, Turn().tool_calls) == ("", ())


def test_a_turn_can_hold_text_calls_or_both():
    assert Turn("hi").text == "hi"
    assert Turn(tool_calls=(call(),)).tool_calls == (call(),)
    both = Turn("looking it up", (call(),))
    assert both.text == "looking it up" and both.tool_calls == (call(),)


def test_a_turn_given_a_list_of_calls_keeps_them_as_a_tuple_so_equal_turns_are_equal():
    turn = Turn(tool_calls=[call()])
    assert isinstance(turn.tool_calls, tuple) and turn == Turn(tool_calls=(call(),))


@pytest.mark.parametrize("bad", [[{"id": "c1"}], ["route"], [None], "route", 3, None])
def test_a_turn_refuses_calls_that_are_not_a_list_of_tool_calls(bad):
    with pytest.raises(ValueError):
        Turn(tool_calls=bad)


@pytest.mark.parametrize("bad", [None, 3, b"hi", ["hi"]])
def test_a_turn_refuses_text_that_is_not_text(bad):
    with pytest.raises(ValueError):
        Turn(bad)


# ---- Message ----------------------------------------------------------------------------------------------------------

def test_a_user_message_and_an_assistant_message_hold_text():
    assert Message("user", "hello").text == "hello"
    assert Message("assistant", "hi").tool_calls == ()


def test_an_assistant_message_can_hold_the_calls_the_model_made():
    assert Message("assistant", "", [call()]).tool_calls == (call(),)
    assert isinstance(Message("assistant", "", [call()]).tool_calls, tuple)
    assert Message("assistant", "one moment", (call("c1"), call("c2"))).tool_calls == (call("c1"), call("c2"))


def test_a_tool_message_answers_one_call_by_its_id():
    answer = Message("tool", '{"ok":true}', tool_call_id="c1")
    assert (answer.role, answer.text, answer.tool_call_id) == ("tool", '{"ok":true}', "c1")


@pytest.mark.parametrize("role", ["system", "USER", "", None, 3])
def test_a_message_has_one_of_three_roles(role):
    with pytest.raises(ValueError):
        Message(role, "hi")


@pytest.mark.parametrize("role", ["user", "tool"])
def test_only_an_assistant_message_can_hold_tool_calls(role):
    with pytest.raises(ValueError):
        Message(role, "hi", (call(),), "c1" if role == "tool" else None)


@pytest.mark.parametrize("id", [None, "", 7])
def test_a_tool_message_must_name_the_call_it_answers(id):
    with pytest.raises(ValueError):
        Message("tool", "{}", tool_call_id=id)


@pytest.mark.parametrize("role", ["user", "assistant"])
@pytest.mark.parametrize("id", ["c1", ""])
def test_only_a_tool_message_can_name_a_call(role, id):
    with pytest.raises(ValueError):
        Message(role, "hi", tool_call_id=id)


@pytest.mark.parametrize("bad", [[{"id": "c1"}], ["route"], "route", 3, None])
def test_the_calls_in_a_message_must_be_tool_calls(bad):
    with pytest.raises(ValueError):
        Message("assistant", "", bad)


@pytest.mark.parametrize("bad", [None, 3, b"hi", ["hi"]])
def test_message_text_must_be_text(bad):
    with pytest.raises(ValueError):
        Message("user", bad)


@pytest.mark.parametrize("thing,field", [(call(), "name"), (Turn(), "text"), (Message("user", "hi"), "text"), (Call("s", (), [], 1), "system")],
                         ids=["ToolCall", "Turn", "Message", "Call"])
def test_these_cannot_be_changed_once_made(thing, field):
    with pytest.raises(dataclasses.FrozenInstanceError):
        setattr(thing, field, "x")


# ---- ModelUnavailable and the port ------------------------------------------------------------------------------------

def test_model_unavailable_is_an_exception_that_keeps_its_message():
    assert issubclass(ModelUnavailable, Exception) and str(ModelUnavailable("busy")) == "busy"


class Other:
    def next_turn(self, system, messages, tools, max_tokens):
        return Turn("x")


def test_a_model_is_anything_with_next_turn():
    assert isinstance(ScriptedModel([]), Model) and isinstance(Other(), Model)
    assert not isinstance(object(), Model)


# ---- ScriptedModel ----------------------------------------------------------------------------------------------------

def test_the_stand_in_plays_its_turns_in_order_one_for_each_call():
    first, second = Turn("one"), Turn(tool_calls=(call(),))
    model = ScriptedModel([first, second])
    assert ask(model) is first and ask(model) is second


def test_the_stand_in_goes_on_after_a_scripted_error():
    error = ModelUnavailable("busy")
    model = ScriptedModel([Turn("a"), error, Turn("b")])
    assert ask(model).text == "a"
    with pytest.raises(ModelUnavailable) as caught:
        ask(model)
    assert caught.value is error
    assert ask(model).text == "b"


def test_the_stand_in_raises_any_scripted_exception_not_only_its_own():
    with pytest.raises(RuntimeError, match="boom"):
        ask(ScriptedModel([RuntimeError("boom")]))


def test_the_stand_in_fails_loudly_when_asked_for_more_turns_than_it_has_and_records_that_call():
    model = ScriptedModel([Turn("a")])
    ask(model)
    with pytest.raises(AssertionError, match="script exhausted"):
        ask(model)
    assert len(model.calls) == 2


def test_an_empty_script_fails_at_the_first_call():
    with pytest.raises(AssertionError, match="script exhausted"):
        ask(ScriptedModel([]))


@pytest.mark.parametrize("script", [[Turn("a"), "b"], [{"text": "a"}], [None], [ModelUnavailable], ["a"]])
def test_a_script_holds_only_turns_and_exception_instances(script):
    with pytest.raises(ValueError):
        ScriptedModel(script)


def test_the_stand_in_records_each_call_as_it_was_made():
    model = ScriptedModel([Turn("a"), Turn("b")])
    first = [Message("user", "hi")]
    model.next_turn("sys one", first, TOOLS, 50)
    model.next_turn("sys two", first + [Message("assistant", "ok")], [], 60)
    assert model.calls == [
        Call("sys one", (Message("user", "hi"),), TOOLS, 50),
        Call("sys two", (Message("user", "hi"), Message("assistant", "ok")), [], 60),
    ]


def test_the_record_is_a_snapshot_not_a_view_of_what_the_caller_goes_on_to_change():
    model = ScriptedModel([Turn("a")])
    messages, tools = [Message("user", "hi")], copy.deepcopy(TOOLS)
    model.next_turn("s", messages, tools, 10)
    messages.append(Message("assistant", "ok"))
    tools[0]["input_schema"]["properties"]["x"] = {}
    (made,) = model.calls
    assert made.messages == (Message("user", "hi"),) and made.tools == TOOLS


def test_a_scripted_error_is_recorded_as_a_call_too():
    model = ScriptedModel([ModelUnavailable("busy")])
    with pytest.raises(ModelUnavailable):
        ask(model)
    assert len(model.calls) == 1
