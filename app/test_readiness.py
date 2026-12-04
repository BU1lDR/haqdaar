"""docs/READINESS.md counts its own rows by hand. The totals table must say what the rows under each heading say. ASCII only."""
import re
from pathlib import Path

TEXT = (Path(__file__).resolve().parent.parent / "docs" / "READINESS.md").read_text(encoding="utf-8")
STATUSES = ("Pass", "N/A", "Partial", "Unverified", "Fail")
ROW = re.compile(r"\| (?:[^|]+ \| )?[^|]+ \| (Pass|N/A|Partial|Unverified|Fail) \| ")  # [number |] title | status | evidence
TOTALS = re.compile(r"\| (\d)\. [^|]*\((\d+)\) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \|")  # part | pass | n/a | partial | unverified | fail


def counted():
    """{part number: counts in the order of STATUSES}, from the rows under each '## N.' heading."""
    parts, part = {}, None
    for line in TEXT.splitlines():
        if heading := re.match(r"## (\d)\.", line):
            part = int(heading.group(1))
            parts[part] = [0] * len(STATUSES)
        elif line.startswith("## "):
            part = None
        elif part and (row := ROW.match(line)):
            parts[part][STATUSES.index(row.group(1))] += 1
    return parts


def stated():
    return {int(m.group(1)): (int(m.group(2)), [int(n) for n in m.groups()[2:]]) for m in map(TOTALS.fullmatch, TEXT.splitlines()) if m}


def test_every_part_says_how_many_rows_have_each_status():
    assert sorted(counted()) == [1, 2, 3, 4]
    for part, (items, numbers) in stated().items():
        assert counted()[part] == numbers, f"part {part}: the rows say {counted()[part]}, the table says {numbers}"
        assert sum(numbers) == items, f"part {part}: {sum(numbers)} rows, the heading says {items}"


def test_the_total_row_adds_up_the_parts():
    row = re.search(r"\| Total \((\d+)\) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \|", TEXT)
    numbers = [int(n) for n in row.groups()[1:]]
    assert numbers == [sum(column) for column in zip(*counted().values())]
    assert sum(numbers) == int(row.group(1))


def test_the_readme_quotes_the_total_row():
    """The README repeats the totals in its status table; a changed status must not leave it saying the old numbers."""
    readme = (Path(__file__).resolve().parent.parent / "README.md").read_text(encoding="utf-8")
    total, passed, na, partial, unverified, failed = re.search(r"\| Total \((\d+)\) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \|", TEXT).groups()
    assert f"{total}-item production checklist" in readme
    assert f"{passed} pass, {na} not applicable, {partial} partial, {unverified} unverified" in readme
    assert failed == "0" or f"{failed} fail" in readme, "a failing row must be said in the README too"


def test_the_docs_say_the_hindi_is_not_yet_reviewed_exactly_while_the_flag_is_false():
    """static/strings.js says whether all the Hindi has been reviewed (the page says nothing of it; while it is false "Listen" does not read Hindi). The README and this file must say the same,
    so the commit that sets HINDI_REVIEWED to true has to change them as well (and the one that sets it to false, add the sentence)."""
    root = Path(__file__).resolve().parent.parent
    flag = re.search(r"export const HINDI_REVIEWED = (true|false);", (root / "static" / "strings.js").read_text(encoding="utf-8")).group(1)
    for name, text in (("README.md", (root / "README.md").read_text(encoding="utf-8")), ("docs/READINESS.md", TEXT)):
        assert ("not yet reviewed" in text) == (flag == "false"), f"{name} must say 'not yet reviewed' exactly while HINDI_REVIEWED is false (it is {flag})"
        assert flag == "true" or "no longer says the Hindi is unreviewed" not in text, f"{name} says the page no longer calls the Hindi unreviewed, and it does"


def test_the_user_test_kit_is_linked_and_says_no_session_has_been_run():
    """docs/USER-TEST.md is a plan for a small test with first-time users, not a result. While it says no session has been run, the README and this file must say so too and link it,
    so the commit that records a first session has to change all three."""
    root = Path(__file__).resolve().parent.parent
    assert "No session has been run" in (root / "docs" / "USER-TEST.md").read_text(encoding="utf-8")
    for name, text in (("README.md", (root / "README.md").read_text(encoding="utf-8")), ("docs/READINESS.md", TEXT)):
        assert "USER-TEST.md" in text and "none has been run" in text, f"{name} must link the user-test kit and say none has been run"
