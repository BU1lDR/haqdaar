"""Self-test for the RBI extras (para 4(1) and paras 178-180) in build_passages.py.
Run: python -I -X utf8 corpus/tools/test_build_passages.py   (from the claim-navigator folder; needs corpus/raw)
The real page lines are taken, one thing is broken at a time, and the cutter must stop with the message of the guard that covers it."""
import importlib.util
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]  # tools -> corpus -> claim-navigator
spec = importlib.util.spec_from_file_location("bp", Path(__file__).resolve().with_name("build_passages.py"))
bp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bp)

PAGE = REPO / "corpus/raw" / bp.SRC["rbi-170md-web-page"]["file"]
LINES = bp.rbi_lines(PAGE)  # read once, before rbi_lines is replaced below


def run(lines):
    """What rbi_extra returns for these page lines, or the message it stops with."""
    bp.rbi_lines = lambda path: lines
    try:
        return bp.rbi_extra(PAGE)
    except SystemExit as e:
        return str(e)


def at(prefix):
    (i,) = [i for i, l in enumerate(LINES) if l.startswith(prefix)]
    return i


def stops(lines, want):
    got = run(lines)
    assert isinstance(got, str) and want in got, f"expected a stop with {want!r}, got {got if isinstance(got, str) else 'a result'}"


got = run(LINES)
assert [q["id"] for q in got] == ["rbi.4.1", "rbi.4.2", "rbi.4.5", "rbi.178", "rbi.179", "rbi.180"], got
assert [q["locator"] for q in got] == ["para 4(1)", "para 4(2)", "para 4(5)", "para 178", "para 179", "para 180"]
starts = ["(1) Accounts with survivorship clause means", "(2) Apostille means", "(5) Bank Rate means",
          "The signatures of both the depositors", "In case the mandate is ‘Former or Survivor’", "If the joint depositors prefer"]
assert all(q["text"].startswith(s) for q, s in zip(got, starts)), "the paragraph number was not cut off, or a marker was"

i = at("178. ")
stops(LINES + [LINES[i]], "found 2 times")  # the line is on the page twice
j = at("(1) Accounts with survivorship clause means")
stops(LINES[:j] + LINES[j + 1:], "found 0 times")  # the line is gone
stops(LINES[:i + 1] + ["(a) an added sub-item"] + LINES[i + 1:], "not as expected")  # a line is glued under para 178
stops(LINES[:j - 1] + ["4. Something else"] + LINES[j:], "not as expected")  # the line above (1) is not the stem of para 4
k = at("A.3 Term deposit account")
stops(LINES[:k] + ["A.3 Term deposits"] + LINES[k + 1:], "headings above it are")  # a heading on the way down has another name
stops(LINES[:k] + ["A.3.1.1.1.1 Term deposit account"] + LINES[k + 1:], "has a gap")  # a heading jumps five levels
stops([("Part " + l if l.startswith("Chapter ") else l) for l in LINES], "no chapter heading")

print("build_passages extras self-test OK")
