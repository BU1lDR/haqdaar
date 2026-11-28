"""What the repo says about how it was made: one line, in the README, and nowhere else. ASCII only."""
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKIP_DIRS = {".git", ".venv", "node_modules", "__pycache__", ".pytest_cache"}
SUFFIXES = {".md", ".py", ".js", ".mjs", ".html", ".json", ".txt", ".toml", ".yml", ".yaml", ".cfg", ".css", ".svg", ".example"}
# The model the app itself runs on is listed by name (the hackathon wants every model listed). That says what the app uses, not how it was made.
RUNTIME_MODEL = re.compile(r"Claude Haiku 4\.5|claude-haiku-4-5[-\w.:%]*", re.I)
MADE_WITH = re.compile(r"claude|AI coding|coding assistant|AI assistant|AI-assisted", re.I)


def repo_lines():
    for folder, dirs, files in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS and Path(folder, d) != ROOT / "corpus" / "raw"]
        for name in files:
            path = Path(folder, name)
            if path.suffix in SUFFIXES and path != Path(__file__).resolve():
                for number, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
                    yield path.relative_to(ROOT).as_posix(), number, line


def test_the_project_says_once_that_it_was_made_with_an_ai_coding_tool():
    hits = [(path, number, line) for path, number, line in repo_lines() if MADE_WITH.search(RUNTIME_MODEL.sub("", line))]
    assert [(path, line.startswith("**AI coding tool:**")) for path, _, line in hits] == [("README.md", True)], (
        f"the README's AI coding tool line is the one place; found {[(path, number) for path, number, _ in hits]}")
