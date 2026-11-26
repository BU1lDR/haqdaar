"""Server-side WAV check. The bytes decide; the file name and Content-Type never do."""
import struct
from dataclasses import dataclass

MAX_BYTES = 3_000_000
MAX_SECONDS = 60
RATES = (16000, 24000)
# Canonical 44-byte PCM header only: RIFF, fmt (16 bytes), data. Files with extra chunks are refused.
_HEADER = struct.Struct("<4sI4s4sIHHIIHH4sI")


class AudioError(Exception):
    """The message is the code and nothing else, so no byte or field value can leak into a log or a response."""

    def __init__(self, code):
        super().__init__(code)
        self.code = code  # "too_large" | "bad_audio" | "too_long"


@dataclass(frozen=True)
class Wav:
    rate: int
    frames: int

    @property
    def seconds(self):
        return self.frames / self.rate


def parse_wav(body: bytes) -> Wav:
    if len(body) > MAX_BYTES:
        raise AudioError("too_large")
    if len(body) < _HEADER.size:
        raise AudioError("bad_audio")
    riff, riff_size, wave, fmt, fmt_size, tag, channels, rate, byte_rate, block, bits, data, data_size = _HEADER.unpack_from(body)
    sound = (riff, wave, fmt, data) == (b"RIFF", b"WAVE", b"fmt ", b"data") and (fmt_size, tag, channels, bits) == (16, 1, 1, 16)
    lengths = riff_size == len(body) - 8 and data_size == len(body) - _HEADER.size and data_size > 0 and data_size % 2 == 0
    if not (sound and rate in RATES and block == 2 and byte_rate == rate * 2 and lengths):
        raise AudioError("bad_audio")
    frames = data_size // 2
    if frames > MAX_SECONDS * rate:
        raise AudioError("too_long")
    return Wav(rate, frames)
