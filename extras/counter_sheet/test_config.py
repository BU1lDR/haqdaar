"""The sheet's settings: the same rules as the voice settings, without the ones that only voice needs."""
import pytest

from extras.counter_sheet.config import FLAG, ConfigError, SheetConfig, flag_on, load


def test_the_flag_name_is_the_one_core_reads():
    assert FLAG == "FEATURE_COUNTER_SHEET"


@pytest.mark.parametrize("value", ["1", "true", "TRUE", " True "])
def test_flag_is_on_only_for_one_or_true(value):
    assert flag_on({FLAG: value}) is True


@pytest.mark.parametrize("value", ["", " ", "0", "false", "yes", "on", "2", "truee", "enabled"])
def test_every_other_flag_value_is_off(value):
    assert flag_on({FLAG: value}) is False


def test_flag_is_off_when_unset():
    assert flag_on({}) is False


def test_the_voice_flag_does_not_turn_the_sheet_on():
    assert flag_on({"FEATURE_VOICE": "1"}) is False


def test_defaults():
    assert load({}) == SheetConfig(per_ip_per_min=30, trusted_hops=0)


WHOLE = [
    # name, field, default, lowest, highest
    ("SHEET_PER_IP_PER_MIN", "per_ip_per_min", 30, 1, 1000),
    ("SHEET_TRUSTED_PROXY_HOPS", "trusted_hops", 0, 0, 5),
]


@pytest.mark.parametrize("name,field,default,low,high", WHOLE)
def test_whole_number_settings_accept_their_range(name, field, default, low, high):
    assert getattr(load({name: str(low)}), field) == low
    assert getattr(load({name: str(high)}), field) == high
    assert getattr(load({name: f" {high} "}), field) == high


@pytest.mark.parametrize("name,field,default,low,high", WHOLE)
def test_whole_number_settings_refuse_anything_outside_it(name, field, default, low, high):
    # "١" is an Arabic-Indic digit one: int() would take it, so only [0-9] must be accepted.
    for bad in [str(low - 1), str(high + 1), "1.5", "abc", "1e2", "+1", "0x1", "1_0", "١", "9999999999"]:
        with pytest.raises(ConfigError, match=name):
            load({name: bad})


@pytest.mark.parametrize("name,field,default,low,high", WHOLE)
def test_an_absurdly_long_number_is_a_config_error_not_a_crash(name, field, default, low, high):
    # int() raises a bare ValueError past 4,300 digits; that would take the app down at start-up instead of keeping the sheet off.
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
