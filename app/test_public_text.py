"""What the repo says in public. How it was made: one line, in the README, and nowhere else. Addresses on a bank's or RBI's site: never
a clickable one. ASCII only."""
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKIP_DIRS = {".git", ".venv", "node_modules", "__pycache__", ".pytest_cache"}
SUFFIXES = {".md", ".py", ".js", ".mjs", ".html", ".json", ".txt", ".toml", ".yml", ".yaml", ".cfg", ".css", ".svg", ".example"}
# The model the app itself runs on is listed by name, as is every library and service it uses. That says what the app uses, not how it was made.
RUNTIME_MODEL = re.compile(r"Claude Haiku 4\.5|claude-haiku-4-5[-\w.:%]*", re.I)
MADE_WITH = re.compile(r"claude|AI coding|coding assistant|AI assistant|AI-assisted", re.I)
# GitHub turns a plain address in a page into a link. The author has not cleared linking to these sites (their terms on copying were
# read, their terms on linking were not), so an address on one of them stays inside a code span, which is not a link.
OFFICIAL_SITE = re.compile(
    r"(?:https?://|www\.)(?:[\w-]+\.)*(?:sbi\.bank\.in|sbi\.co\.in|hdfc\.bank\.in|hdfcbank\.com|icici\.bank\.in|icicibank\.com|rbi\.org\.in)", re.I)
CODE_SPAN = re.compile(r"`[^`\n]*`")
# The project is called HaqDaar (haqdaar in lowercase where a name is a folder, a service, a cache or a key). Its first name, in Latin letters and in
# Devanagari (written as escapes, so this file stays ASCII), is in no file.
OLD_NAME = re.compile(r"claim[ _-]?navigator|\u0928\u0947\u0935\u093f\u0917\u0947\u091f\u0930", re.I)
NAME = re.compile(r"haq[ _-]?daar", re.I)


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


def test_no_page_makes_an_address_on_a_bank_or_rbi_site_clickable():
    hits, fenced, last = [], False, None
    for path, number, line in repo_lines():
        if not path.endswith(".md"):
            continue
        if path != last:
            fenced, last = False, path
        if line.lstrip().startswith("```"):
            fenced = not fenced
        elif not fenced and OFFICIAL_SITE.search(CODE_SPAN.sub("", line)):
            hits.append((path, number))
    assert hits == [], f"a clickable address on a bank's or RBI's site: {hits}"


def test_the_projects_first_name_is_in_no_file():
    hits = [(path, number) for path, number, line in repo_lines() if OLD_NAME.search(line)]
    assert hits == [], f"the project's first name is still in: {hits}"


def test_the_name_is_spelled_haqdaar_and_the_readme_opens_with_it():
    spelled = sorted({m.group(0) for _, _, line in repo_lines() for m in NAME.finditer(line)})
    assert set(spelled) <= {"HaqDaar", "haqdaar"}, f"the name is spelled another way: {spelled}"
    assert (ROOT / "README.md").read_text(encoding="utf-8").splitlines()[0] == "# HaqDaar"
