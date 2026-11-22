"""The generated JSON: which files exist, how they are written, and what the writer does with a stale one.

Run from the repo root: python -m pytest contract
"""
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from contract.fixtures import generated_files

HERE = Path(__file__).resolve().parent
NAMES = ("two_banks_no_nominee", "nominee_icici", "icici_term_deposit_on_threshold")
FILES = {
    "case.schema.json", "result.schema.json", "doc_info.json",
    *(f"fixtures/{name}.{kind}.json" for name in NAMES for kind in ("case", "result")),
}


def test_the_generator_makes_these_nine_files():
    assert set(generated_files()) == FILES


def test_every_generated_file_is_json_indented_by_two_in_its_own_script_with_a_final_newline():
    files = generated_files()
    for rel, text in files.items():
        assert json.dumps(json.loads(text), indent=2, ensure_ascii=False) + "\n" == text, rel
    for rel in ("doc_info.json", "fixtures/nominee_icici.result.json"):  # a check with nothing to check proves nothing
        assert not files[rel].isascii() and "\\u" not in files[rel], rel


def _copy_of_the_tree(tmp_path):
    """contract/ and the corpus file it reads, so the writer can run without touching the real files."""
    shutil.copytree(HERE, tmp_path / "contract", ignore=shutil.ignore_patterns("__pycache__"))
    (tmp_path / "corpus").mkdir()
    shutil.copy(HERE.parent / "corpus" / "passages.json", tmp_path / "corpus")
    (tmp_path / "contract" / "fixtures" / "renamed.case.json").write_text("{}", encoding="utf-8")
    (tmp_path / "contract" / "fixtures" / "notes.txt").write_text("keep", encoding="utf-8")


def _run(tmp_path, *args):
    env = {**os.environ, "PYTHONUTF8": "0"}  # a console without UTF-8 mode: the writer must not lean on the default
    return subprocess.run(
        [sys.executable, "-m", "contract.fixtures", *args], cwd=tmp_path, env=env, capture_output=True, text=True
    )


def test_write_makes_every_file_byte_for_byte_and_removes_only_the_stale_json(tmp_path):
    _copy_of_the_tree(tmp_path)
    done = _run(tmp_path, "--write")
    assert done.returncode == 0, done.stderr
    for rel, text in generated_files().items():
        assert (tmp_path / "contract" / rel).read_bytes() == text.encode("utf-8"), rel  # LF, UTF-8, on any platform
    assert not (tmp_path / "contract" / "fixtures" / "renamed.case.json").exists()
    assert (tmp_path / "contract" / "fixtures" / "notes.txt").read_text(encoding="utf-8") == "keep"


@pytest.mark.parametrize("args", [(), ("--writes",)])
def test_the_command_line_writes_only_when_given_exactly_write(tmp_path, args):
    _copy_of_the_tree(tmp_path)
    done = _run(tmp_path, *args)
    assert done.returncode != 0 and "usage" in done.stderr
    assert (tmp_path / "contract" / "fixtures" / "renamed.case.json").exists()  # nothing was written or removed
