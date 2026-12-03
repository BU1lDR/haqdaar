"""The counter sheet link, and the sheet itself as the browser prints it, in a real browser.

browser_tests/browser.test.mjs drives headless Edge or Chrome over the DevTools protocol, against the demo server started
here on a free local port: real key presses, the real sheet route, the browser's own print-to-PDF to count A4 pages.
Nothing leaves the machine. It is skipped, with the reason shown by `pytest -rs`, when Node or a browser is missing.
Set SHEET_PDF_DIR to a folder to keep the PDFs the browser prints; `pytest -rP` shows the measured page counts.
"""
import os
import re
import subprocess
import threading
import time
from pathlib import Path

import pytest
import uvicorn

from contract.citations import collect
from contract.fixtures import FIXTURES
from extras.counter_sheet.strings import UI
from extras.demo_server import SHEET_PAGE, create_app
from extras.voice.test_browser import BROWSER, NODE, needs_browser, without_credentials

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def every_clause_not_found():
    """The longest the daily read can make a sheet: every clause the sample sheets cite says its file was not found again (the longest line, bold and boxed)."""
    cited = {}
    for _, result in FIXTURES.values():
        for plan in result.plans:
            for c in collect(plan):
                cited.setdefault(c.source, set()).add(c.passage_id)
    return {"live": {source: {"date": "2026-12-03", "bad": sorted(ids), "unread": []} for source, ids in cited.items()}, "hand": {}, "titles": {}}


@pytest.fixture(params=["plain", "every_clause_not_found"])
def sheet_demo_url(request, tmp_path):
    """The sheet demo page, served by the real app on a free port for the length of one test: once with sheets as they are with no daily read, once with
    the daily read at its longest, so the page counts the test measures hold for both."""
    status = every_clause_not_found if request.param == "every_clause_not_found" else None
    server = uvicorn.Server(uvicorn.Config(create_app(tmp_path / "ledger.json", sheet_status=status), host="127.0.0.1", port=0, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 10
    while not server.started and thread.is_alive() and time.monotonic() < deadline:
        time.sleep(0.02)
    assert server.started, "the demo server did not start"
    port = server.servers[0].sockets[0].getsockname()[1]
    try:
        yield f"http://127.0.0.1:{port}{SHEET_PAGE}"
    finally:
        server.should_exit = True
        thread.join(timeout=10)


@needs_browser
def test_the_counter_sheet_link_and_the_printed_sheet_work_in_a_real_browser(sheet_demo_url):
    env = {
        **without_credentials(os.environ),
        "SHEET_BROWSER": BROWSER,
        "SHEET_DEMO_URL": sheet_demo_url,
        "SHEET_TITLE_EN": UI["en"]["title"],
        "SHEET_TITLE_HI": UI["hi"]["title"],
    }
    run = subprocess.run(
        [NODE, "--test", "--test-force-exit", "--test-timeout=120000", "extras/counter_sheet/browser_tests/browser.test.mjs"],
        cwd=ROOT, env=env, capture_output=True, encoding="utf-8", timeout=300,
    )
    out = run.stdout + run.stderr
    print(out)  # `pytest -rP` shows the measured page counts, which the node runner reports as diagnostics
    assert run.returncode == 0, out[-6000:]
    assert int(re.search(r"pass (\d+)", out).group(1)) > 0, "the Node runner found no passing tests"
