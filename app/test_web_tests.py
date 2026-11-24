"""Runs the page's own node tests (web_tests/*.test.mjs) under pytest, so one command runs everything."""
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
NODE = shutil.which("node")


@pytest.mark.skipif(NODE is None, reason="node is not installed")
def test_the_page_logic_passes_its_node_tests():
    files = sorted((ROOT / "web_tests").glob("*.test.mjs"))
    assert files, "web_tests has no tests"
    # node counts an empty test file as one passing test, so a file that lost its tests would not show in the total below
    empty = [p.name for p in files if not re.search(r"^test\(", p.read_text(encoding="utf-8"), re.M)]
    assert empty == [], f"these node test files declare no test: {empty}"
    tests = [str(p) for p in files]
    r = subprocess.run([NODE, "--test", "--test-force-exit", "--test-timeout=20000", *tests], cwd=ROOT, capture_output=True, timeout=300)
    out = r.stdout.decode("utf-8", "replace") + r.stderr.decode("utf-8", "replace")
    assert r.returncode == 0, out[-4000:]
    ran = re.search(r"tests (\d+)", out)
    assert ran and int(ran.group(1)) > 0, "node ran no tests"
