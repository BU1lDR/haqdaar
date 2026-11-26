"""Shared test setup for extras: no network, ever."""
import ipaddress
import socket

import pytest

_real_connect = socket.socket.connect
_real_connect_ex = socket.socket.connect_ex


def _is_local(address) -> bool:
    if not isinstance(address, tuple):  # AF_UNIX paths
        return True
    host = address[0]
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:  # a hostname: only "localhost" counts as local
        return host == "localhost"


@pytest.fixture(autouse=True)
def network_violations(monkeypatch):
    """Fail any test that connects a socket to a non-loopback address.

    The attempt is raised AND recorded, and the teardown asserts the record is empty,
    so a library that swallows the exception still fails the test. Loopback stays open
    because asyncio's self-pipe uses it on Windows.
    """
    hits = []

    def guard(real):
        def connect(self, address):
            if not _is_local(address):
                hits.append(address)
                raise AssertionError(f"network access attempted: {address!r}")
            return real(self, address)

        return connect

    monkeypatch.setattr(socket.socket, "connect", guard(_real_connect))
    monkeypatch.setattr(socket.socket, "connect_ex", guard(_real_connect_ex))
    yield hits
    assert not hits, f"tests tried to reach the network: {hits}"


@pytest.fixture
def make_wav():
    """Build WAV bytes with a canonical 44-byte header; the keyword arguments let a test forge any field."""
    import struct

    def build(seconds=1.0, rate=16000, channels=1, bits=16, *, riff_size=None, data_size=None, payload=None, tail=b"", fmt_tag=1):
        block = channels * bits // 8
        data = payload if payload is not None else b"\x00" * (int(seconds * rate) * block)
        header = struct.pack(
            "<4sI4s4sIHHIIHH4sI",
            b"RIFF", 36 + len(data) if riff_size is None else riff_size, b"WAVE",
            b"fmt ", 16, fmt_tag, channels, rate, rate * block, block, bits,
            b"data", len(data) if data_size is None else data_size,
        )
        return header + data + tail

    return build
