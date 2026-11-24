"""The copilot's settings: the same rules as the counter sheet's and the voice settings, with the limits the copilot needs.

The names are an interface: core's `.env.example` and a host's secret settings spell them, so the list below pins every one."""
import pytest

from extras.copilot.config import FLAG, ConfigError, CopilotConfig, flag_on, load


def test_the_flag_name_is_the_one_core_reads():
    assert FLAG == "FEATURE_COPILOT"


@pytest.mark.parametrize("value", ["1", "true", "TRUE", " True "])
def test_flag_is_on_only_for_one_or_true(value):
    assert flag_on({FLAG: value}) is True


@pytest.mark.parametrize("value", ["", " ", "0", "false", "yes", "on", "2", "truee", "enabled"])
def test_every_other_flag_value_is_off(value):
    assert flag_on({FLAG: value}) is False


def test_flag_is_off_when_unset():
    assert flag_on({}) is False


@pytest.mark.parametrize("other", ["FEATURE_VOICE", "FEATURE_COUNTER_SHEET", "FEATURE_WHATIF", "FEATURE_GATHER"])
def test_another_features_flag_does_not_turn_the_copilot_on(other):
    assert flag_on({other: "1"}) is False


def test_defaults():
    assert load({}) == CopilotConfig(per_ip_per_min=6, global_per_min=30, max_steps=4, max_tool_calls=3, max_tokens=700,
                                     timeout_s=40, trusted_hops=0)


WHOLE = [
    # name, field, default, lowest, highest
    ("COPILOT_PER_IP_PER_MIN", "per_ip_per_min", 6, 1, 1000),
    ("COPILOT_GLOBAL_PER_MIN", "global_per_min", 30, 1, 1000),
    ("COPILOT_MAX_STEPS", "max_steps", 4, 1, 8),
    ("COPILOT_MAX_TOOL_CALLS", "max_tool_calls", 3, 1, 6),
    ("COPILOT_MAX_TOKENS", "max_tokens", 700, 100, 4000),
    ("COPILOT_TIMEOUT_S", "timeout_s", 40, 1, 120),
    ("COPILOT_TRUSTED_PROXY_HOPS", "trusted_hops", 0, 0, 5),
]


def test_every_field_has_a_setting_and_every_setting_a_field():
    assert [field for _, field, *_ in WHOLE] == list(CopilotConfig.__dataclass_fields__)


@pytest.mark.parametrize("name,field,default,low,high", WHOLE)
def test_whole_number_settings_accept_their_range(name, field, default, low, high):
    assert getattr(load({name: str(low)}), field) == low
    assert getattr(load({name: str(high)}), field) == high
    assert getattr(load({name: f" {high} "}), field) == high


@pytest.mark.parametrize("name,field,default,low,high", WHOLE)
def test_each_setting_changes_its_own_field_and_no_other(name, field, default, low, high):
    changed = load({name: str(high)})
    assert changed == CopilotConfig(**{**vars(load({})), field: high})


@pytest.mark.parametrize("name,field,default,low,high", WHOLE)
def test_whole_number_settings_refuse_anything_outside_it(name, field, default, low, high):
    # "١" is an Arabic-Indic digit one: int() would take it, so only [0-9] must be accepted.
    for bad in [str(low - 1), str(high + 1), "1.5", "abc", "1e2", "+1", "0x1", "1_0", "١", "9999999999"]:
        with pytest.raises(ConfigError, match=name):
            load({name: bad})


@pytest.mark.parametrize("name,field,default,low,high", WHOLE)
def test_an_absurdly_long_number_is_a_config_error_not_a_crash(name, field, default, low, high):
    # int() raises a bare ValueError past 4,300 digits; that would take the app down at start-up instead of keeping the copilot off.
    with pytest.raises(ConfigError, match=name):
        load({name: "9" * 5000})


@pytest.mark.parametrize("name,field,default,low,high", WHOLE)
def test_a_blank_setting_means_the_default(name, field, default, low, high):
    assert getattr(load({name: ""}), field) == default
    assert getattr(load({name: "  "}), field) == default


@pytest.mark.parametrize("name", [name for name, *_ in WHOLE])
def test_error_messages_never_echo_the_bad_value(name):
    with pytest.raises(ConfigError) as caught:
        load({name: "hunter2-not-a-number"})
    assert "hunter2" not in str(caught.value)
