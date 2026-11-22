"""Speech-to-text behind one small interface: transcribe(wav, lang) -> text. Tests and the demo server use FakeTranscriber."""


class BudgetExhausted(Exception):
    """The provider says the budget is used up. The route switches voice off for good."""


class FakeTranscriber:
    """Returns what it was given, or raises the error it was given. It never opens a connection."""

    def __init__(self, result="papa guzar gaye, SBI aur HDFC mein account hai, nominee nahi hai", error=None):
        self.result, self.error = result, error

    def transcribe(self, wav, lang):
        if self.error is not None:
            raise self.error
        return self.result


class LiveTranscriber:
    """A stub on purpose: it raises and never connects. Wiring it needs the provider's current docs and a
    separate API key, and the first live call needs the owner's go-ahead.

    The request shape below is UNVERIFIED: it has not been checked against the provider's current docs.
    Re-check every line on the first live call. The model id, the endpoint URL and the auth header form are
    deliberately not recorded here: take them from the docs.
      - multipart body: a JSON part named "request" (model, audioEncoding "WAV", mode "PUSH_TO_TALK",
        languageBias as a list holding a language name such as "Hindi", optional keywords) and a file part
        named "audio"
      - the reply is JSON with a "transcript" string; silence gives an empty transcript with HTTP 200
      - languages seen: Hindi, Tamil, Telugu, Kannada, Marathi, Bengali, English; Hinglish (Roman-script
        Hindi) is untested
      - price: $0.18 per hour of audio, which is what ledger.PRICE_MICRO_PER_SECOND assumes
    """

    def transcribe(self, wav, lang):
        raise NotImplementedError("live transcription is not wired; see extras/README.md")
