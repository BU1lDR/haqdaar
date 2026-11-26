import pytest

from extras.voice.config import ConfigError, VoiceConfig, flag_on, load


@pytest.fixture
def env(tmp_path):
    """The one setting that has no default; every test adds or overrides what it is about."""
    return {"VOICE_LEDGER_PATH": str(tmp_path / "ledger.json")}


@pytest.mark.parametrize("value", ["1", "true", "TRUE", " True "])
def test_flag_is_on_only_for_one_or_true(value):
    assert flag_on({"FEATURE_VOICE": value}) is True


@pytest.mark.parametrize("value", ["", " ", "0", "false", "yes", "on", "2", "truee", "enabled"])
def test_every_other_flag_value_is_off(value):
    assert flag_on({"FEATURE_VOICE": value}) is False


def test_flag_is_off_when_unset():
    assert flag_on({}) is False


def test_defaults(env, tmp_path):
    assert load(env) == VoiceConfig(
        ledger_path=tmp_path / "ledger.json",
        limit_micro=10_000_000,  # $10
        per_ip_per_min=5,
        global_per_min=30,
        status_per_min=60,
        timeout_s=30,
        trusted_hops=0,
    )


@pytest.mark.parametrize("path", [None, "", "   "])
def test_ledger_path_is_required(path):
    environ = {} if path is None else {"VOICE_LEDGER_PATH": path}
    with pytest.raises(ConfigError, match="VOICE_LEDGER_PATH"):
        load(environ)


def test_ledger_path_must_be_absolute():
    with pytest.raises(ConfigError, match="VOICE_LEDGER_PATH"):
        load({"VOICE_LEDGER_PATH": "ledger.json"})


def test_ledger_directory_must_exist(tmp_path):
    with pytest.raises(ConfigError, match="VOICE_LEDGER_PATH"):
        load({"VOICE_LEDGER_PATH": str(tmp_path / "missing" / "ledger.json")})


@pytest.mark.parametrize(
    "value,micro",
    [("10", 10_000_000), ("2.5", 2_500_000), ("0.000001", 1), ("100", 100_000_000), ("100.000000", 100_000_000), (" 3 ", 3_000_000), ("010", 10_000_000)],
)
def test_limit_is_read_as_exact_micro_dollars(env, value, micro):
    assert load({**env, "VOICE_LIMIT_USD": value}).limit_micro == micro


@pytest.mark.parametrize(
    "value",
    ["0", "0.0", "0.000000", "100.000001", "101", "1000", "-1", "abc", "1e1", "NaN", "Infinity", "1,5", "$10", "1_0", "+10", ".5", "1.", "10.1234567", "\u0661\u0660"],
)
def test_limit_that_is_zero_above_100_or_not_a_plain_decimal_is_refused(env, value):
    with pytest.raises(ConfigError, match="VOICE_LIMIT_USD"):
        load({**env, "VOICE_LIMIT_USD": value})


@pytest.mark.parametrize("value", ["", "  "])
def test_blank_limit_means_the_default(env, value):
    assert load({**env, "VOICE_LIMIT_USD": value}).limit_micro == 10_000_000


WHOLE = [
    # name, field, default, lowest, highest
    ("VOICE_PER_IP_PER_MIN", "per_ip_per_min", 5, 1, 1000),
    ("VOICE_GLOBAL_PER_MIN", "global_per_min", 30, 1, 1000),
    ("VOICE_STATUS_PER_MIN", "status_per_min", 60, 1, 1000),
    ("VOICE_TIMEOUT_S", "timeout_s", 30, 1, 120),
    ("VOICE_TRUSTED_PROXY_HOPS", "trusted_hops", 0, 0, 5),
]


@pytest.mark.parametrize("name,field,default,low,high", WHOLE)
def test_whole_number_settings_accept_their_range(env, name, field, default, low, high):
    assert getattr(load({**env, name: str(low)}), field) == low
    assert getattr(load({**env, name: str(high)}), field) == high
    assert getattr(load({**env, name: f" {high} "}), field) == high


@pytest.mark.parametrize("name,field,default,low,high", WHOLE)
def test_whole_number_settings_refuse_anything_outside_it(env, name, field, default, low, high):
    for bad in [str(low - 1), str(high + 1), "1.5", "abc", "1e2", "+1", "0x1", "1_0", "\u0661", "9999999999"]:
        with pytest.raises(ConfigError, match=name):
            load({**env, name: bad})


@pytest.mark.parametrize("name,field,default,low,high", WHOLE)
def test_an_absurdly_long_number_is_a_config_error_not_a_crash(env, name, field, default, low, high):
    # int() raises a bare ValueError past 4,300 digits; that would take the app down at start-up instead of keeping voice off.
    with pytest.raises(ConfigError, match=name):
        load({**env, name: "9" * 5000})


@pytest.mark.parametrize("name,field,default,low,high", WHOLE)
def test_blank_whole_number_setting_means_the_default(env, name, field, default, low, high):
    assert getattr(load({**env, name: ""}), field) == default
    assert getattr(load({**env, name: "  "}), field) == default


@pytest.mark.parametrize(
    "name,value",
    [
        ("VOICE_LIMIT_USD", "hunter2-not-a-number"),
        ("VOICE_PER_IP_PER_MIN", "hunter2-not-a-number"),
        ("VOICE_LEDGER_PATH", "hunter2/relative/ledger.json"),
    ],
)
def test_error_messages_never_echo_the_bad_value(env, name, value):
    with pytest.raises(ConfigError) as caught:
        load({**env, name: value})
    assert "hunter2" not in str(caught.value)


def test_missing_directory_error_does_not_echo_the_path(tmp_path):
    with pytest.raises(ConfigError) as caught:
        load({"VOICE_LEDGER_PATH": str(tmp_path / "hunter2-dir" / "ledger.json")})
    assert "hunter2" not in str(caught.value)
