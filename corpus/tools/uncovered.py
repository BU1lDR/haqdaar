"""Reading aid: the numbers (and number words and units) that a source has and no passage has. Not a proof.
Usage: python -I -X utf8 uncovered.py <repo_dir> <report_file>      (repo_dir = the claim-navigator folder)
Reports, per PDF source, every stretch with a number that no passage covers, and whether the cutter's reading (pdftotext)
and the crosscheck's reading (PyMuPDF) of the source hold the same digit tokens; then the numbers inside each RBI
paragraph (264-325) that the corpus leaves out. A person reads the report: a block is fine only if it is not a rule."""
import importlib.util
import json
import re
import sys
from collections import Counter
from pathlib import Path

DIGITS = r"\d+(?:[,.]\d+)*"  # 15,00,000  2.5  1872
NUM = re.compile(
    DIGITS
    + r"|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve"
    r"|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty"
    r"|hundreds?|thousands?|lakhs?|crores?|million|per ?cent|days?|weeks?|months?|years?)\b"
    r"|%",
    re.I,
)


# Words for a death, a survivor, an heir, a nomination or a claim. \b keeps "denomination" from being "nomination".
KEYWORDS = re.compile(
    r"deceas|death|demise|expire[sd]?\b|passed away|bereave|widow|next of kin|\bkin\b"
    r"|legal heir|\bheirs?\b|survivor|nominee|\bnomination|succession|successor|probate|testament|\bwill\b of|\bestate\b"
    r"|legal representative|letters? of administration|\bclaims?\b|claimant|indemnity|indemnif",
    re.I,
)


def keyword_lines(lines, first, after, texts):
    """The lines outside lines[first:after] that have a KEYWORDS match, as (line number from 1, line, held).
    held: a passage in `texts` is exactly that line, or that line without its paragraph number ("178. ")."""
    kept = set(texts)
    return [(i + 1, l, l in kept or re.sub(r"^\d+\.\s+", "", l) in kept)
            for i, l in enumerate(lines) if not first <= i < after and KEYWORDS.search(l)]


def number_diff(a, b):
    """The digit tokens that text a has and text b lacks, and the reverse, with counts (two readings of one source)."""
    ca, cb = (Counter(re.findall(DIGITS, t)) for t in (a, b))
    return ca - cb, cb - ca


def uncovered(flat, covered, pad=50):
    """The stretches of `flat`, each with `pad` characters of text around it, that hold a number no passage in `covered` has.
    A passage covers every place its text occurs, so identical text elsewhere in the source counts as covered. A number that
    a passage covers only in part is reported. A passage whose text is not in `flat` is an error."""
    mask = bytearray(len(flat))  # 1 where some passage covers the character
    for t in covered:
        i = flat.find(t)
        if i < 0:
            raise ValueError(f"passage text not found in the source text: {t[:50]!r}")
        while i >= 0:
            mask[i:i + len(t)] = b"\1" * len(t)
            i = flat.find(t, i + 1)
    spans = []
    for m in NUM.finditer(flat):
        if all(mask[m.start():m.end()]):
            continue
        a, b = max(0, m.start() - pad), min(len(flat), m.end() + pad)
        if spans and a <= spans[-1][1]:
            spans[-1][1] = max(spans[-1][1], b)
        else:
            spans.append([a, b])
    return [flat[a:b] for a, b in spans]


def load(path):
    """A sibling module by path (python -I keeps this folder off sys.path)."""
    spec = importlib.util.spec_from_file_location(path.stem, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def main(repo, out):
    repo = Path(repo)
    here = Path(__file__).resolve().parent
    bp, cc = load(here / "build_passages.py"), load(here / "crosscheck.py")
    raw = repo / "corpus" / "raw"
    passages = json.loads((repo / "corpus/passages.json").read_text(encoding="utf-8"))["passages"]
    print("PDF sources: numbers, number words and units that no passage covers (50 characters of text either side)", file=out)
    for sid in bp.SPECS:
        flat = " ".join(bp.pdf_lines(raw, sid)[0])
        blocks = uncovered(flat, [p["text"] for p in passages if p["source"] == sid])
        a, b = number_diff(flat, cc.source_text(repo, sid))
        agree = "same digit tokens" if not (a or b) else f"DIFFER: only pdftotext {dict(a)}; only PyMuPDF {dict(b)}"
        print(f"\n== {sid}: {len(blocks)} blocks; two readers: {agree}", file=out)
        for blk in blocks:
            print("   " + " ".join(blk.split()), file=out)
    rbi = raw / bp.SRC["rbi-170md-web-page"]["file"]
    print("\n\nRBI paragraphs 264-325 that the corpus leaves out: numbers, number words and units in each (30 characters either side)", file=out)
    paras, _ = bp.rbi_paras(rbi)  # stops if the page is not the one the cutter was written for
    for q in paras:
        why = bp.rbi_reason(q["n"])
        if why:
            print(f"\n== para {q['n']} ({why})", file=out)
            for blk in uncovered("\n".join(q["lines"]), [], pad=30):
                print("   " + " ".join(blk.split()), file=out)
    page = bp.rbi_lines(rbi)
    first = next(i for i, l in enumerate(page) if l.startswith(bp.RBI_FIRST))  # once: rbi_paras has just checked
    after = next(i for i in range(first, len(page)) if page[i].startswith(bp.RBI_AFTER))
    hits = keyword_lines(page, first, after, [p["text"] for p in passages if p["source"] == "rbi-170md-web-page"])
    held = sum(h for _, _, h in hits)
    print(f"\n\nRBI page, all {len(page)} lines: the lines outside paras 264-325 (which are page lines {first + 1}-{after}) with a word for a death,"
          f" a survivor, an heir, a nomination or a claim.\nWords: {KEYWORDS.pattern}", file=out)
    print(f"{len(hits)} lines: {held} are held by a passage (a passage is the line, or the line without its paragraph number), {len(hits) - held} are not", file=out)
    for n, line, h in hits:
        print(f"@{n} {'HELD' if h else 'not held'}: {line}", file=out)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    with open(sys.argv[2], "w", encoding="utf-8", newline="\n") as f:
        main(sys.argv[1], f)
