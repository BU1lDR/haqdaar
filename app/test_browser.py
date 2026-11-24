"""The page, driven in a real headless browser (Edge or Chrome) against the real app with fake model clients.

The scenes are in web_tests/browser/page.mjs (the driver is cdp.mjs). Skipped when node or a browser is not installed;
set BROWSER to a browser's path to choose one.
"""
import contextlib
import os
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

import pytest
import uvicorn

from app.main import create_app

ROOT = Path(__file__).resolve().parent.parent
NODE = shutil.which("node")
INSTALLED = (
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
)


def find_browser():
    named = os.environ.get("BROWSER")
    if named:
        return named
    for name in ("msedge", "chrome", "google-chrome", "chromium"):
        found = shutil.which(name)
        if found:
            return found
    return next((p for p in INSTALLED if Path(p).exists()), None)


@contextlib.contextmanager
def served(app):
    """Run the app on a free local port in a thread, and give its address."""
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=0, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    end = time.monotonic() + 10
    while not server.started:
        if not thread.is_alive() or time.monotonic() > end:
            raise RuntimeError("the server did not start")
        time.sleep(0.02)
    try:
        yield "http://127.0.0.1:%d" % server.servers[0].sockets[0].getsockname()[1]
    finally:
        server.should_exit = True
        thread.join(10)


def intake_client(text):
    return {}


def qa_client(question, offered):
    return {"passage_ids": []}


@pytest.mark.skipif(NODE is None or find_browser() is None, reason="node or a browser is not installed")
def test_the_page_in_a_real_browser():
    with served(create_app(client=intake_client, qa_client=qa_client, environ={})) as page_url, served(create_app(environ={})) as bare_url:
        env = {**os.environ, "PAGE_URL": page_url, "BARE_URL": bare_url, "BROWSER": find_browser()}
        done = subprocess.run(
            [NODE, "--test", "--test-force-exit", "--test-timeout=60000", "web_tests/browser/page.mjs"],
            cwd=ROOT, env=env, capture_output=True, timeout=600,
        )
    out = done.stdout.decode("utf-8", "replace") + done.stderr.decode("utf-8", "replace")
    assert done.returncode == 0, out[-4000:]
    assert int(re.search(r"tests (\d+)", out).group(1)) > 0
