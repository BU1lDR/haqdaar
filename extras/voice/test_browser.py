"""The voice control in a real browser.

browser_tests/browser.test.mjs drives headless Edge or Chrome over the DevTools protocol, against the demo server started
here on a free local port: real key presses, a fake microphone, the real route. Nothing leaves the machine.
The test is skipped, with the reason shown by `pytest -rs`, when Node or a browser is missing.
"""
import os
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

import pytest
import uvicorn

from extras.demo_server import PAGE, SAMPLES, create_app

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
NODE = shutil.which("node")

INSTALLED = [
    ("PROGRAMFILES(X86)", r"Microsoft\Edge\Application\msedge.exe"),
    ("PROGRAMFILES", r"Microsoft\Edge\Application\msedge.exe"),
    ("PROGRAMFILES", r"Google\Chrome\Application\chrome.exe"),
    ("PROGRAMFILES(X86)", r"Google\Chrome\Application\chrome.exe"),
    ("LOCALAPPDATA", r"Google\Chrome\Application\chrome.exe"),
]
ON_PATH = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome", "msedge"]


def find_browser():
    """The path in VOICE_BROWSER if it is set, else the first Chrome-family browser found, else None."""
    chosen = os.environ.get("VOICE_BROWSER")
    if chosen:
        return chosen if Path(chosen).is_file() else None
    candidates = [Path(os.environ[var]) / rel for var, rel in INSTALLED if var in os.environ]
    candidates += [Path(found) for name in ON_PATH if (found := shutil.which(name))]
    return next((str(path) for path in candidates if path.is_file()), None)


BROWSER = find_browser()
needs_browser = pytest.mark.skipif(
    NODE is None or BROWSER is None,
    reason="node or a Chrome-family browser was not found (VOICE_BROWSER can point at one), so the browser test did not run",
)


@pytest.fixture
def demo_url(tmp_path):
    """The demo page, served by the real app on a free port for the length of one test."""
    server = uvicorn.Server(uvicorn.Config(create_app(tmp_path / "ledger.json"), host="127.0.0.1", port=0, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 10
    while not server.started and thread.is_alive() and time.monotonic() < deadline:
        time.sleep(0.02)
    assert server.started, "the demo server did not start"
    port = server.servers[0].sockets[0].getsockname()[1]
    try:
        yield f"http://127.0.0.1:{port}{PAGE}"
    finally:
        server.should_exit = True
        thread.join(timeout=10)


def without_credentials(environ):
    """The browser under test has no use for a credential, so it is not handed one. ponytail: by name, not a guarantee."""
    return {name: value for name, value in environ.items() if not re.search(r"KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL", name, re.I)}


@needs_browser
def test_the_voice_control_works_in_a_real_browser(demo_url):
    env = {
        **without_credentials(os.environ),
        "VOICE_BROWSER": BROWSER,
        "VOICE_DEMO_URL": demo_url,
        "VOICE_SAMPLE_HI": SAMPLES["hi"],
        "VOICE_SAMPLE_EN": SAMPLES["en"],
    }
    run = subprocess.run(
        [NODE, "--test", "--test-force-exit", "--test-timeout=60000", "extras/voice/browser_tests/browser.test.mjs"],
        cwd=ROOT, env=env, capture_output=True, encoding="utf-8", timeout=300,
    )
    out = run.stdout + run.stderr
    assert run.returncode == 0, out[-6000:]
    assert int(re.search(r"pass (\d+)", out).group(1)) > 0, "the Node runner found no passing tests"


def test_the_credential_filter_drops_names_that_look_like_one():
    kept = without_credentials({"PATH": "a", "TEMP": "b", "SOME_API_KEY": "x", "Auth_Token": "y", "DB_PASSWORD": "z", "MY_SECRET": "w"})
    assert kept == {"PATH": "a", "TEMP": "b"}
