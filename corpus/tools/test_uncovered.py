"""Self-test for uncovered.py. Run: python -I -X utf8 corpus/tools/test_uncovered.py   (from the claim-navigator folder)"""
import importlib.util
from collections import Counter
from pathlib import Path

spec = importlib.util.spec_from_file_location("uncovered", Path(__file__).resolve().with_name("uncovered.py"))
un = importlib.util.module_from_spec(spec)
spec.loader.exec_module(un)

flat = ("Claims up to ₹15,00,000 need no surety. The bank settles within 15 calendar days. "
        "Form 7 is filed in 30 days. Lockers are covered by Annex 3.")
covered = ["Claims up to ₹15,00,000 need no surety.", "The bank settles within 15 calendar days."]

# only the numbers (and units) that no passage has are reported, each with pad characters of text around it;
# the matches "30" and "days" are two apart, so their windows come out as one block
assert un.uncovered(flat, covered, pad=2) == ["m 7 i", "n 30 days. ", "x 3."]

# nothing is reported when every number is in a passage
assert un.uncovered(flat, [flat]) == []

# a passage whose text occurs twice covers both places, and a number at the very start of a passage is covered
assert un.uncovered("Wait 5 days. Other words. Wait 5 days.", ["Wait 5 days."]) == []
assert un.uncovered("30 days apply. Other words.", ["30 days apply."]) == []

# a number that a passage only partly covers is reported
assert un.uncovered("Pay 1,000 now.", ["Pay 1,"], pad=0) == ["1,000"]

# a number written in words or a unit without digits is reported too
assert any("three months" in b for b in un.uncovered("Pay within three months of the claim.", []))

# numbers close together come out as one block, not two
assert len(un.uncovered("A 10 days and 20 days B.", [], pad=20)) == 1

# a passage that is not in the text means the text is not the one the passages were cut from
try:
    un.uncovered("Pay 5 now.", ["Pay 6 now."])
except ValueError:
    pass
else:
    raise SystemExit("a passage that is not in the text was accepted")

# the digit tokens that one reading of a source has and the other reading lacks, each way round, with counts
assert un.number_diff("pay 5 days, 15,00,000 and 7", "pay 5 days, 15,00,000 and 8") == (Counter({"7": 1}), Counter({"8": 1}))
assert un.number_diff("1 2 2", "2 1 2") == (Counter(), Counter())
assert un.number_diff("3 3", "3") == (Counter({"3": 1}), Counter())

# The whole-page keyword scan: the lines outside the span page[first:after] that have a death or succession word, as
# (line number from 1, line, held). held = a passage is exactly that line, or that line without its paragraph number.
page = ["Annex IV- Settlement of Claims", "(2) Apostille means a death certificate", "1. Nominee rules.", "2. Death of a depositor.",
        "3. Gamma.", "178. One depositor expires.", "A small denomination note", "The Heir may sign.", "Take their cash.", "Plain words.",
        "12. Death rules."]
held = ["(2) Apostille means a death certificate", "One depositor expires.", "12. Death rules."]
assert un.keyword_lines(page, 2, 5, held) == [
    (1, "Annex IV- Settlement of Claims", False),    # a word on a line that no passage is
    (2, "(2) Apostille means a death certificate", True),  # a passage is exactly this line
    (6, "178. One depositor expires.", True),        # a passage is this line without "178. "
    (8, "The Heir may sign.", False),                 # lines 3-5 are the span, first line and last line included; "denomination"
    (11, "12. Death rules.", True),                  # (line 7) is not "nomination" and "their" (line 9) is not "heir"; a passage
]                                                    # that keeps its number is the line exactly
# a passage that is only part of the line does not hold it: something on the line was left out
assert un.keyword_lines(["(2) Apostille means a death certificate and more"], 0, 0, held[:1]) == [
    (1, "(2) Apostille means a death certificate and more", False)]

print("uncovered self-test OK")
