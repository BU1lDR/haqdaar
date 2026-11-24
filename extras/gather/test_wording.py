"""The gathering list's notice ends the way the counter sheet's notice does, in both languages.

The words live in two places: the list's strings.js and the sheet's strings.py. This reads the first one through Node and fails
if its closing clause (everything after its first comma) is not the end of the second.
"""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from extras.counter_sheet.strings import UI

ROOT = Path(__file__).resolve().parents[2]
NODE = shutil.which("node")


@pytest.mark.skipif(NODE is None, reason="node is not installed, so strings.js could not be read")
@pytest.mark.parametrize("lang", ["en", "hi"])
def test_the_notice_ends_as_the_counter_sheets_notice_does(lang):
    script = "import { TEXT } from './static/extras/gather/strings.js'; console.log(JSON.stringify(TEXT.policy));"
    run = subprocess.run([NODE, "--input-type=module", "-e", script], cwd=ROOT, capture_output=True, encoding="utf-8", timeout=30)
    assert run.returncode == 0, run.stderr
    closing = json.loads(run.stdout)[lang].split(", ", 1)[1]
    assert closing.strip(), "the list's notice has no closing clause to compare"
    assert UI[lang]["policy_fallback"].endswith(closing), f"{lang}: the list says {closing!r}; the sheet's notice does not end that way"
