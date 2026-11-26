"""The browser side of the gathering list.

The Node tests under web_tests/ (the grouping of documents by their shared key, and the words) run from here, so one pytest
command covers everything. The list itself, in a real browser, is test_browser.py.
"""
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node is not installed, so the browser-side tests did not run")


@needs_node
def test_the_node_tests_pass():
    # a test that waits for something that never comes fails after 4 s instead of stalling the run
    run = subprocess.run(
        [NODE, "--test", "--test-force-exit", "--test-timeout=4000", "extras/gather/web_tests/*.test.mjs"],
        cwd=ROOT, capture_output=True, timeout=120,
    )
    out = run.stdout.decode() + run.stderr.decode()
    assert run.returncode == 0, out
    assert int(re.search(r"tests (\d+)", out).group(1)) > 0, "the Node runner found no tests"
