import pytest

from extras.voice.transcribe import BudgetExhausted, FakeTranscriber, LiveTranscriber


def test_fake_returns_its_transcript_whatever_the_audio_and_language():
    assert FakeTranscriber("namaste").transcribe(b"anything", "hi") == "namaste"
    assert FakeTranscriber("hello").transcribe(b"", "en") == "hello"


def test_fake_default_is_a_non_empty_sentence_for_the_demo():
    text = FakeTranscriber().transcribe(b"x", "hi")
    assert isinstance(text, str) and text.strip()


def test_fake_can_return_a_value_that_is_not_text_so_the_route_can_be_tested_against_it():
    assert FakeTranscriber(None).transcribe(b"x", "hi") is None


def test_fake_raises_the_error_it_was_given():
    with pytest.raises(BudgetExhausted):
        FakeTranscriber(error=BudgetExhausted()).transcribe(b"x", "hi")
    with pytest.raises(RuntimeError):
        FakeTranscriber(error=RuntimeError("boom")).transcribe(b"x", "hi")


def test_live_transcriber_is_a_stub_that_raises_and_reaches_no_network():
    # The network guard in conftest fails this test if anything tries to connect.
    with pytest.raises(NotImplementedError):
        LiveTranscriber().transcribe(b"x", "hi")
