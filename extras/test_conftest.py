import socket
import subprocess
import sys
from pathlib import Path

import pytest


def test_guard_blocks_non_loopback_connects_and_leaves_loopback_open(network_violations):
    # 192.0.2.1 is TEST-NET-1 (documentation range): never routable, so even a broken guard reaches no real host.
    with pytest.raises(AssertionError):
        socket.create_connection(("192.0.2.1", 9), timeout=0.2)
    assert network_violations == [("192.0.2.1", 9)]
    network_violations.clear()  # expected here; every other test must end with the list empty

    with socket.socket() as server:  # loopback stays open: asyncio itself needs it on Windows
        server.bind(("127.0.0.1", 0))
        server.listen(1)
        socket.create_connection(server.getsockname(), timeout=2).close()
    assert network_violations == []


def test_teardown_fails_a_test_that_swallowed_the_blocked_connect(tmp_path):
    # Code under test that catches Exception (e.g. to answer 502) would hide the blocked connect; the teardown must still fail it.
    (tmp_path / "conftest.py").write_text(Path(__file__).with_name("conftest.py").read_text(encoding="utf-8"), encoding="utf-8")
    (tmp_path / "test_swallow.py").write_text(
        "import socket\n"
        "def test_swallows():\n"
        "    try:\n"
        "        socket.create_connection(('192.0.2.1', 9), timeout=0.2)\n"
        "    except AssertionError:\n"
        "        pass\n",
        encoding="utf-8",
    )
    run = subprocess.run(
        [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider"],
        cwd=tmp_path, capture_output=True, encoding="utf-8", errors="replace", timeout=60,
    )
    assert run.returncode != 0
    assert "tests tried to reach the network" in run.stdout
