"""The case copilot panel's Node tests (its reducer and its words), run under pytest so one command runs everything.

The tests themselves are extras/copilot/web_tests/*.test.mjs; they need Node and nothing else, no page and no network.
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
        [NODE, "--test", "--test-force-exit", "--test-timeout=4000", "extras/copilot/web_tests/*.test.mjs"],
        cwd=ROOT, capture_output=True, timeout=120,
    )
    out = run.stdout.decode() + run.stderr.decode()
    assert run.returncode == 0, out
    assert int(re.search(r"tests (\d+)", out).group(1)) > 0, "the Node runner found no tests"
