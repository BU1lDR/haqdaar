"""The what-if panel in a real browser.

browser_tests/browser.test.mjs drives headless Edge or Chrome over the DevTools protocol, against the demo server started here on a
free local port: real key presses, real focus, the real stylesheet. Nothing leaves the machine. It is skipped, with the reason shown
by `pytest -rs`, when Node or a browser is missing.
"""
import os
import re
import subprocess
import threading
import time
from pathlib import Path

import pytest
import uvicorn

from extras.demo_server import WHATIF_PAGE, create_app
from extras.voice.test_browser import BROWSER, NODE, needs_browser, without_credentials

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


@pytest.fixture
def whatif_demo_url(tmp_path):
    """The what-if demo page, served by the real app on a free port for the length of one test."""
    server = uvicorn.Server(uvicorn.Config(create_app(tmp_path / "ledger.json"), host="127.0.0.1", port=0, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 10
    while not server.started and thread.is_alive() and time.monotonic() < deadline:
        time.sleep(0.02)
    assert server.started, "the demo server did not start"
    port = server.servers[0].sockets[0].getsockname()[1]
    try:
        yield f"http://127.0.0.1:{port}{WHATIF_PAGE}"
    finally:
        server.should_exit = True
        thread.join(timeout=10)


@needs_browser
def test_the_what_if_panel_works_in_a_real_browser(whatif_demo_url):
    env = {**without_credentials(os.environ), "WHATIF_BROWSER": BROWSER, "WHATIF_DEMO_URL": whatif_demo_url}
    run = subprocess.run(
        [NODE, "--test", "--test-force-exit", "--test-timeout=60000", "extras/whatif/browser_tests/browser.test.mjs"],
        cwd=ROOT, env=env, capture_output=True, encoding="utf-8", timeout=300,
    )
    out = run.stdout + run.stderr
    print(out)
    assert run.returncode == 0, out[-6000:]
    assert int(re.search(r"pass (\d+)", out).group(1)) > 0, "the Node runner found no passing tests"
