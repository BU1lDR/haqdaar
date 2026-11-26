import pytest

from extras.voice.audio import MAX_BYTES, AudioError, parse_wav


def code_of(body):
    with pytest.raises(AudioError) as caught:
        parse_wav(body)
    return caught.value.code


@pytest.mark.parametrize("rate", [16000, 24000])
def test_accepts_mono_16bit_pcm(make_wav, rate):
    wav = parse_wav(make_wav(seconds=2.0, rate=rate))
    assert (wav.rate, wav.seconds) == (rate, 2.0)


def test_accepts_exactly_60_seconds_and_rejects_one_frame_more(make_wav):
    assert parse_wav(make_wav(payload=b"\x00\x00" * (60 * 16000))).seconds == 60
    assert code_of(make_wav(payload=b"\x00\x00" * (60 * 16000 + 1))) == "too_long"


@pytest.mark.parametrize(
    "forged",
    [dict(channels=2), dict(bits=8), dict(rate=44100), dict(rate=8000), dict(fmt_tag=3)],
    ids=["stereo", "8-bit", "44.1kHz", "8kHz", "float-format"],
)
def test_rejects_wrong_format(make_wav, forged):
    assert code_of(make_wav(**forged)) == "bad_audio"


def test_rejects_over_60_seconds_even_when_under_3mb(make_wav):
    body = make_wav(seconds=61, rate=16000)
    assert len(body) < MAX_BYTES
    assert code_of(body) == "too_long"


def test_size_limit_is_checked_before_anything_else_and_is_inclusive():
    assert code_of(b"\x00" * (MAX_BYTES + 1)) == "too_large"
    assert code_of(b"\x00" * MAX_BYTES) == "bad_audio"  # at the limit: size is fine, content is not a WAV


@pytest.mark.parametrize("body", [b"", b"RIFF", b"hello" * 20, b"ID3" + b"\x00" * 100], ids=["empty", "truncated", "text", "mp3-tag"])
def test_rejects_non_wav_bytes(body):
    assert code_of(body) == "bad_audio"


@pytest.mark.parametrize(
    "forged",
    [dict(data_size=10_000_000), dict(data_size=1), dict(riff_size=999), dict(tail=b"LIST\x04\x00\x00\x00abcd")],
    ids=["data-claims-more", "data-claims-less", "riff-lies", "trailing-bytes"],
)
def test_rejects_header_that_lies_about_length(make_wav, forged):
    assert code_of(make_wav(seconds=1.0, **forged)) == "bad_audio"


def test_rejects_odd_sample_bytes_and_empty_clip(make_wav):
    assert code_of(make_wav(payload=b"\x00" * 3)) == "bad_audio"
    assert code_of(make_wav(payload=b"")) == "bad_audio"


def test_error_carries_only_its_code(make_wav):
    with pytest.raises(AudioError) as caught:
        parse_wav(make_wav(channels=2))
    assert str(caught.value) == "bad_audio"


@pytest.mark.parametrize(
    "offset,patch",
    [
        (0, b"RIFX"), (8, b"WAVX"), (12, b"fmtX"), (36, b"datX"),
        (16, b"\x12\x00\x00\x00"),  # fmt chunk size 18: not the canonical layout
        (20, b"\x03\x00"),          # format tag: float, not PCM
        (22, b"\x02\x00"),          # channels: 2
        (28, b"\x01\x00\x00\x00"),  # byte rate lies (a parser that derives duration from it would disagree with us)
        (32, b"\x01\x00"), (32, b"\x04\x00"),  # block align lies (same risk: frames = bytes / block)
        (34, b"\x08\x00"),          # bits per sample: 8
    ],
    ids=["RIFF", "WAVE", "fmt", "data", "fmt-size", "tag", "channels", "byte-rate", "block-1", "block-4", "bits"],
)
def test_rejects_a_header_with_exactly_one_forged_field(make_wav, offset, patch):
    body = bytearray(make_wav(seconds=1.0))
    body[offset:offset + len(patch)] = patch
    assert code_of(bytes(body)) == "bad_audio"
