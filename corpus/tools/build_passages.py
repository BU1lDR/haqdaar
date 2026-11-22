"""Usage: python -I -X utf8 build_passages.py <corpus_dir> --dump <out_dir> | --build | --check
Stdlib only; needs `pdftotext` on PATH (xpdf 4.06 was used). Reads the saved RBI page and bank PDFs; executes nothing from them.
  --dump <dir> : write each source's cleaned, line-structured text to <dir>/<source-id>.txt (for reading and for writing anchors)
  --build      : cut the numbered, dated, verbatim passages, run every check, write <corpus_dir>/passages.json
  --check      : re-derive and compare with the committed passages.json (the extractor line is ignored); writes nothing
"""
import hashlib
import json
import re
import shutil
import subprocess
import sys
from collections import namedtuple
from html.parser import HTMLParser
from pathlib import Path

RETRIEVED = "2026-11-21"  # the day the files under corpus/raw were downloaded (see SOURCES.md)

HDFC = "https://www.hdfc.bank.in/content/dam/hdfcbankpws/in/en/pdf/forms-centre/personal-banking/death-claim-settlement/"
ICICI = "https://www.icici.bank.in/content/dam/icicibank/india/managed-assets/docs/pdf/"


def fail(msg):
    sys.exit("FAIL: " + msg)


def norm(s):
    return re.sub(r"\s+", " ", s.replace(" ", " ")).strip()


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def S(file, kind, title, asof, basis, url, layout=True):
    return dict(file=file, kind=kind, title=title, asOf=asof, asOfBasis=basis, url=url, layout=layout)


# source id (the ids used in SOURCES.md) -> where the raw file is and how to describe it
SRC = {
    "rbi-170md-web-page": S(
        "rbi-170md-web-page/page.html", "html",
        "Reserve Bank of India (Commercial Banks - Responsible Business Conduct) Directions, 2025, RBI/2025-26/170 (Updated as on October 1, 2026)",
        "2026-10-01", "printed on the page: Updated as on October 1, 2026 (issued November 28, 2025)",
        "https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=13140"),
    "sbi-forms": S(
        "sbi-deceased-claim-forms/sbi-revised-deceased-claim-forms-18122025.pdf", "pdf",
        "State Bank of India, Revised Deceased Claim Forms for Deposits and Safe Deposit Lockers (Annex I-A to I-E)",
        "2025-12-18", "date in the file name; the PDF was created 2025-11-21",
        "https://sbi.bank.in/documents/16012/22770835/18122025_Revised+Deceased+Claim+Forms+for+Deposits+and+Safe+Deposit+Lockers.pdf/719e7408-ed57-a359-2c33-ccb12ba6d362?t=1766040111244"),
    "hdfc-policy": S(
        "hdfc-comprehensive-deposit-policy/Comprehensive_Deposit_Policy.pdf", "pdf",
        "HDFC Bank, Comprehensive Deposit Policy",
        "2025-06", "page footer: June 2025; the PDF was created 2025-07-05",
        "https://www.hdfc.bank.in/content/dam/hdfcbankpws/in/en/personal-banking/discover-products/interest-rates/Comprehensive_Deposit_Policy.pdf"),
    "hdfc-i-a": S(
        "hdfc-death-claim-settlement-forms/annexure-i-a-cases-with-nomination-or-joint-account-with-survivorship-clause.pdf", "pdf",
        "HDFC Bank, Annex I-A (claim form: nomination or joint account with survivorship clause)",
        None, "undated; the PDF was created 2026-03-12",
        HDFC + "annexure-i-a-cases-with-nomination-or-joint-account-with-survivorship-clause.pdf"),
    "hdfc-i-b": S(
        "hdfc-death-claim-settlement-forms/annexure-i-b-cases-other-than-nomination-or-joint-account-with-survivorship-clause.pdf", "pdf",
        "HDFC Bank, Annex I-B (claim form: cases other than nomination or joint account with survivorship clause)",
        None, "undated; the PDF was created 2026-03-12",
        HDFC + "annexure-i-b-cases-other-than-nomination-or-joint-account-with-survivorship-clause.pdf"),
    "hdfc-i-c": S(
        "hdfc-death-claim-settlement-forms/annexure-i-c-bond-of-indemnity-surety.pdf", "pdf",
        "HDFC Bank, Annex I-C (bond of indemnity / surety)",
        None, "undated; the PDF was created 2026-03-12",
        HDFC + "annexure-i-c-bond-of-indemnity-surety.pdf"),
    "hdfc-i-d": S(
        "hdfc-death-claim-settlement-forms/annexure-i-d-letter-of-disclaimer-no-objection.pdf", "pdf",
        "HDFC Bank, Annex I-D (letter of disclaimer / no objection)",
        None, "undated; the PDF was created 2026-03-12",
        HDFC + "annexure-i-d-letter-of-disclaimer-no-objection.pdf"),
    "hdfc-i-e": S(
        "hdfc-death-claim-settlement-forms/annexure-i-e-declaration-affidavit.pdf", "pdf",
        "HDFC Bank, Annex I-E (declaration / affidavit)",
        None, "undated; the PDF was created 2026-03-12",
        HDFC + "annexure-i-e-declaration-affidavit.pdf"),
    "icici-policy": S(
        "icici-deceased-depositors-policy/deceased-depositors-policy.pdf", "pdf",
        "ICICI Bank, Customer Service Policy - Deceased Depositors Policy along with Nomination Rules",
        "2026-04-18", "first line of the PDF: Annexure A approved by board on April 18, 2026; the PDF was created 2026-06-09",
        ICICI + "deceased-depositors-policy.pdf"),
    "icici-annex-1": S(
        "icici-deceased-claim-annexes/annex-1-claim-form-for-accounts-with-nominee-or-survivorship-clause-deposit-accounts-and_locker.pdf", "pdf",
        "ICICI Bank, Annex 1 (claim form for accounts with nominee / survivorship clause)",
        None, "undated; the PDF was created 2026-03-30",
        ICICI + "annex-1-claim-form-for-accounts-with-nominee-or-survivorship-clause-deposit-accounts-and_locker.pdf"),
    "icici-annex-2": S(
        "icici-deceased-claim-annexes/annex-2-claim-form-for-accounts-without-nominee-and-survivorship_clause.pdf", "pdf",
        "ICICI Bank, Annex 2 (claim form for accounts without nominee and survivorship clause)",
        None, "undated; the PDF was created 2026-10-26 and modified 2026-11-03",
        ICICI + "annex-2-claim-form-for-accounts-without-nominee-and-survivorship_clause.pdf", layout=False),
    "icici-annex-3-surety": S(
        "icici-deceased-claim-annexes/annex-3-bond-of-indemnity-and-surety-for-deposit_accounts.pdf", "pdf",
        "ICICI Bank, Annex 3 (bond of indemnity and surety for deposit accounts)",
        None, "undated; the PDF was created 2026-04-15",
        ICICI + "annex-3-bond-of-indemnity-and-surety-for-deposit_accounts.pdf"),
    "icici-annex-4": S(
        "icici-deceased-claim-annexes/annex-4-letter-of-disclaimer-no_objection.pdf", "pdf",
        "ICICI Bank, Annex 4 (letter of disclaimer / no objection)",
        None, "undated; the PDF was created 2026-03-30",
        ICICI + "annex-4-letter-of-disclaimer-no_objection.pdf"),
    "icici-annex-5": S(
        "icici-deceased-claim-annexes/annex-5-declaration_affidavit.pdf", "pdf",
        "ICICI Bank, Annex 5 (declaration / affidavit)",
        None, "undated; the PDF was created 2026-03-30",
        ICICI + "annex-5-declaration_affidavit.pdf"),
    "icici-annex-16": S(
        "icici-deceased-claim-annexes/annex-16-noc-from-legal-heir-for-premature-withdrawal-of_fd.pdf", "pdf",
        "ICICI Bank, Annex 16 (NOC from legal heir for premature withdrawal of FD)",
        None, "undated; the PDF was created 2024-06-25 (older than the policy, which does not cite Annex 16 by number)",
        ICICI + "annex-16-noc-from-legal-heir-for-premature-withdrawal-of_fd.pdf"),
}

# ---------------------------------------------------------------- text extraction and cleaning
LIG = {0xFB00: "ff", 0xFB01: "fi", 0xFB02: "fl", 0xFB03: "ffi", 0xFB04: "ffl", 0xFB05: "st", 0xFB06: "st"}
FURN = {  # page furniture, whole-line patterns, per source
    "sbi-forms": re.compile(r"\d+/\d+"),
    "icici-policy": re.compile(r"P a g e \d+ \| 10"),
    "icici-annex-2": re.compile(r"Pg\. No\. \d+/6"),
}
HDFC_FOOT = "Comprehensive Deposit Policy June 2025"


def pdf_text(path, layout):
    exe = shutil.which("pdftotext") or fail("pdftotext not found on PATH")
    cmd = [exe] + (["-layout"] if layout else []) + ["-enc", "UTF-8", str(path), "-"]
    return subprocess.run(cmd, capture_output=True, check=True).stdout.decode("utf-8")


def extractor():
    exe = shutil.which("pdftotext") or fail("pdftotext not found on PATH")
    r = subprocess.run([exe, "-v"], capture_output=True)
    return (r.stderr + r.stdout).decode("utf-8", "replace").splitlines()[0].strip()


def pdf_lines(raw, sid):
    s = SRC[sid]
    t = pdf_text(raw / s["file"], s["layout"]).replace("\f", "\n").replace(" ", " ").translate(LIG)
    log = []
    if sid == "sbi-forms":  # the rupee sign extracts as a backtick right before the digits
        t, n = re.subn(r"`(?=\d)", "₹", t)
        log.append(f"backtick->rupee sign x{n}")
        t, n = re.subn(r"\((\w) \)", r"(\1)", t)  # item (f) of form I-B para 2 extracts as "(f )"; the page prints "(f)"
        log.append(f"'(x )' -> '(x)' x{n}")
    t, n = re.subn(r"_{3,}", "____", t)  # blank form fields
    log.append(f"underscore runs shortened x{n}")
    lines = [l for l in (re.sub(r"\s+", " ", x).strip() for x in t.split("\n")) if l]
    out, drop, i = [], [], 0
    while i < len(lines):
        l = lines[i]
        if sid == "hdfc-policy":
            if re.fullmatch(r"\d{1,3}", l) and i + 1 < len(lines) and lines[i + 1] == HDFC_FOOT:
                drop.append(l + " | " + HDFC_FOOT)
                i += 2
                continue
            if l == HDFC_FOOT:
                drop.append(l)
                i += 1
                continue
        f = FURN.get(sid)
        if f and f.fullmatch(l):
            drop.append(l)
            i += 1
            continue
        out.append(l)
        i += 1
    log.append(f"page furniture removed x{len(drop)}")
    return out, log, drop


# ---------------------------------------------------------------- RBI web page
class _Text(HTMLParser):
    SKIP = {"script", "style", "noscript"}
    BLOCK = {"p", "div", "li", "tr", "table", "h1", "h2", "h3", "h4", "h5", "h6", "br", "ul", "ol", "section", "article"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.skip = [], 0

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip += 1
        if tag in self.BLOCK:
            self.out.append("\n")
        if tag in ("td", "th"):
            self.out.append("\t")

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.skip:
            self.skip -= 1
        if tag in self.BLOCK:
            self.out.append("\n")

    def handle_data(self, data):
        if not self.skip:
            self.out.append(data.replace("\n", " ").replace("\r", " "))


RBI_FIRST = "264. The Government of India has notified the Banking Laws (Amendment) Act, 2025"
RBI_AFTER = "Chapter VIII – Responsible Lending Conduct"
RBI_D = "D. Nomination Facility in Deposit Accounts, Safe Deposit Lockers and Articles kept in Safe Custody"
RBI_HEAD = re.compile(r"^[DE]\.\s|^[DE](?:\.\d+)+\s")
RBI_DROP = [  # paragraphs left out of the corpus, with the reason (the build prints each one for review)
    (265, 265, "nomination facility offered at account opening; not needed to settle a claim"),
    (267, 269, "informing about nomination and recording a refusal at opening; not needed to settle a claim"),
    (272, 280, "registering and acknowledging nominations, passbook entries, publicity; not needed to settle a claim"),
    (281, 281, "deleted by RBI"),
    (299, 314, "safe deposit lockers and safe custody; out of scope"),
    (320, 320, "safe deposit lockers and safe custody only (its text says so); out of scope"),
    (322, 322, "safe deposit lockers and safe custody only (its text says so); out of scope"),
]
RBI_LAST = 325
# The headings the page must show between paras 264 and 325, as "<para they precede> <heading number>" (read and checked by hand, 2026-11-21).
RBI_HEADS = ("265 D.1|267 D.2|270 D.3|277 D.4|279 D.5|281 E.|284 E.1|284 E.1.1|287 E.1.2|287 E.1.2.1|288 E.1.2.1.1|290 E.1.2.1.2|"
             "291 E.1.2.2|291 E.1.2.2.1|293 E.1.2.2.2|295 E.1.3|296 E.1.4|298 E.1.5|299 E.2|299 E.2.1|308 E.2.2|308 E.2.2.1|"
             "310 E.2.2.2|310 E.2.2.2.1|312 E.2.2.2.2|313 E.2.3|315 E.3|319 E.4|321 E.5|323 E.6|324 E.7|325 E.8").split("|")


def hdepth(h):  # "D." and "E." are level 1; every ".n" in the number adds one level
    return 1 + len(re.findall(r"\.\d+", h.split(" ", 1)[0]))


def rbi_reason(n):
    for a, b, why in RBI_DROP:
        if a <= n <= b:
            return why
    return None


def rbi_lines(path):
    p = _Text()
    p.feed(path.read_bytes().decode("utf-8", errors="replace"))
    rows = []
    for line in "".join(p.out).replace("\xa0", " ").split("\n"):
        cells = [re.sub(r"\s+", " ", c).strip() for c in line.split("\t")]
        rows.append(" | ".join(c for c in cells if c))
    return [l for l in rows if l]


def rbi_paras(path):
    lines = rbi_lines(path)
    first = [i for i, l in enumerate(lines) if l.startswith(RBI_FIRST)]
    if len(first) != 1:
        fail(f"RBI start anchor found {len(first)} times")
    s = first[0]
    if norm(lines[s - 1]) != norm(RBI_D):
        fail("the line before para 264 is not the D heading: " + lines[s - 1])
    e = next((i for i in range(s, len(lines)) if lines[i].startswith(RBI_AFTER)), None)
    if e is None:
        fail("RBI end anchor (Chapter VIII heading) not found after para 264")
    paras, heads, stack, want, cur = [], [], [RBI_D], 264, None
    for l in lines[s:e]:
        m = re.match(r"(\d{3})\.\s?(.*)", l)
        if m:
            if int(m.group(1)) != want:
                fail(f"RBI paragraph numbering: found {m.group(1)}, expected {want}")
            cur = dict(n=want, path=list(stack), lines=[m.group(2)] if m.group(2) else [])
            paras.append(cur)
            want += 1
        elif RBI_HEAD.match(l):
            stack = stack[:hdepth(l) - 1] + [l]
            if len(stack) != hdepth(l):
                fail("RBI heading hierarchy has a gap at: " + l)
            heads.append((want, l))
        else:
            cur["lines"].append(l)
    if want != RBI_LAST + 1:
        fail(f"RBI paragraphs end at {want - 1}, expected {RBI_LAST}")
    found = [f"{n} {h.split(' ', 1)[0]}" for n, h in heads]
    if found != RBI_HEADS:
        fail("RBI headings differ from RBI_HEADS: extra " + repr([x for x in found if x not in RBI_HEADS])
             + " missing " + repr([x for x in RBI_HEADS if x not in found]))
    if any(" | " in l for q in paras for l in q["lines"]):
        print("WARNING: table cells (' | ') inside the RBI slice; review")
    return paras, heads


# Passages outside paras 264-325 that the claim rules need. The scan in uncovered.py (KEYWORDS: words for a death, a survivor, an
# heir, a nomination or a claim; `python -I -X utf8 corpus/tools/uncovered.py <repo_dir> <report_file>` re-runs it) lists every page
# line outside the slice that has one of those words; each was read, and SOURCES.md says what was left out. The ones taken are
# para 4(1), the definition of "accounts with survivorship clause", and paras 178-180, which say what happens to a joint term
# deposit when one depositor dies. Para 4 also has two definitions that passages in the slice (and the ICICI policy) use and that
# carry content of their own: (2) Apostille, used by para 324, and (5) Bank Rate, used by para 321. The other definitions are left
# out: most are not used by any passage; (8), (12), (22), (25), (26) only point to other Directions that the corpus does not hold;
# (9) "Customer" is defined again by para 283 for the claims section.
# Each is ONE page line that occurs once; the line before and the line after must start as listed, so nothing is dropped from it
# or glued to it; `heads` is the heading stack the page shows above it (built the way rbi_paras builds it); `cut` is how many
# characters at the start of the line are the paragraph number, which the locator carries instead of the text.
A_ = "A. Opening / Operation of Deposit Accounts"
A3 = "A.3 Term deposit account"
A34 = "A.3.4 Repayment of term deposits"
RBI_EXTRA = [
    dict(id="rbi.4.1", loc="para 4(1)", start="(1) Accounts with survivorship clause means", cut=0,
         before="4. In these Directions, unless the context states otherwise", after="(2) Apostille means", heads=["C. Definitions"]),
    dict(id="rbi.4.2", loc="para 4(2)", start="(2) Apostille means", cut=0,
         before="(1) Accounts with survivorship clause means", after="(3) Annual Percentage Rate", heads=["C. Definitions"]),
    dict(id="rbi.4.5", loc="para 4(5)", start="(5) Bank Rate means", cut=0,
         before="(ii) Interest paid on savings bank account balances", after="(6) Benchmark Prime Lending Rate", heads=["C. Definitions"]),
    dict(id="rbi.178", loc="para 178", start="178. ", cut=5, before=A34, after="179. ", heads=[A_, A3, A34]),
    dict(id="rbi.179", loc="para 179", start="179. ", cut=5, before="178. ", after="180. ", heads=[A_, A3, A34]),
    dict(id="rbi.180", loc="para 180", start="180. ", cut=5, before="179. ", after="181. ", heads=[A_, A3, A34]),
]


def rbi_extra(path):
    lines, out = rbi_lines(path), []
    for x in RBI_EXTRA:
        hit = [i for i, l in enumerate(lines) if l.startswith(x["start"])]
        if len(hit) != 1:
            fail(f"{x['id']}: its page line was found {len(hit)} times")
        i = hit[0]
        if not (lines[i - 1].startswith(x["before"]) and lines[i + 1].startswith(x["after"])):
            fail(f"{x['id']}: the lines around it are not as expected: {lines[i - 1][:70]!r} / {lines[i + 1][:70]!r}")
        chap = max((j for j in range(i) if re.match(r"Chapter [IVXLC]+ – ", lines[j])), default=None)
        if chap is None:
            fail(f"{x['id']}: no chapter heading above it")
        stack = []
        for l in lines[chap + 1:i]:
            if re.match(r"[A-Z]\. |[A-Z](?:\.\d+)+ ", l) and len(l) < 160:
                stack = stack[:hdepth(l) - 1] + [l]
                if len(stack) != hdepth(l):
                    fail(f"{x['id']}: heading hierarchy has a gap at: {l}")
        if stack != x["heads"]:
            fail(f"{x['id']}: headings above it are {stack!r}, expected {x['heads']!r}")
        out.append(dict(id=x["id"], source="rbi-170md-web-page", locator=x["loc"], path=stack, text=lines[i][x["cut"]:]))
    return out


def rbi_dump(paras):
    out, last = [], None
    for q in paras:
        if q["path"] != last:
            out.append("## " + " > ".join(q["path"]))
            last = q["path"]
        why = rbi_reason(q["n"])
        out.append(f"[{'KEEP' if why is None else 'DROP: ' + why}]")
        out.append(f"{q['n']}. " + "\n".join(q["lines"]))
    return "\n".join(out) + "\n"


# ---------------------------------------------------------------- explicit passage specs for the bank PDFs
# Sp(id, locator, start, end, note): `start` is a phrase that occurs exactly once in the cleaned text; the passage runs
#   end=None      up to the next spec's start (exclusive)
#   end="<x"      up to, not including, the first x after start
#   end="x"       through the first x after start (inclusive)
Sp = namedtuple("Sp", "id loc start end note", defaults=(None, None))
SPECS = {}
# What is kept from the bank documents: who can claim, which form applies, documents, undertakings, thresholds, disputes, time and interest.
# What is left out: blank tables, signature and office-use blocks, lockers and safe custody (out of scope), text that repeats a kept passage word for word.
# Section headings go in `loc`, not in the text. A `note` only states a fact about the extraction.
BOXES = "Laid out as boxes in the form; the text is in reading order, so which items belong together may differ from the page."
TICKS = "The tick-boxes of the form are not in the extracted text; each line is a separate option."

SPECS["sbi-forms"] = [
    Sp("sbi.i-a.title", "Annex I-A, title", "Annex I-A Application Form",
       "(cases with Nomination or Joint Account with survivorship clause)"),
    Sp("sbi.i-a.decl", "Annex I-A, opening declaration", "Claim as *Nominee/ Survivor for Payment of Balances"),
    Sp("sbi.i-a.2", "Annex I-A, para 2 (information about the deceased)",
       "2. I/ We furnish below the required information about the deceased customer: (a) Date and Place of Death ____ "
       "(b) Details of Death Certificate No. ____ dated____ Authority____ (copy enclosed). "
       "(Original to be produced for verification) (c) Age (as on the date of death)",
       "<3. I/ We, therefore, submit my/ our Claim as Nominee(s)/ Survivor(s)/ Guardian"),
    Sp("sbi.i-a.5", "Annex I-A, para 5 (undertakings)",
       "5. I/ We undertake that (i) I/ We shall hold/ receive the aforesaid amount/ articles in a fiduciary capacity",
       "from the balance held by the Deceased in the aforementioned account(s)."),
    Sp("sbi.i-a.6", "Annex I-A, para 6 (documents attached)",
       "6. I/ We have attached the following documents for the purpose of settlement of my/ our claim:",
       "Nominee(s)/ Survivor(s) making the claim."),
    Sp("sbi.i-a.fn1", "Annex I-A, footnote 1 (officially valid document)",
       "1 “Officially Valid Document” (OVD) means", "containing details of name and address."),
    Sp("sbi.i-a.fn2", "Annex I-A, footnote 2 (thumb impression)",
       "2 In case a claimant is unable to sign", "known to the bank."),
    Sp("sbi.i-b.title", "Annex I-B, title", "Annex I-B Application Form",
       "(cases other than Nomination or Joint Account with survivorship clause)"),
    Sp("sbi.i-b.decl", "Annex I-B, opening declaration",
       "Claim for Payment of Balances in the *Deposit Accounts/ Release of Contents of Safe Deposit Locker/",
       "not traceable since ____."),
    Sp("sbi.i-b.2", "Annex I-B, para 2 (information about the deceased and the legal heirs)",
       "2. I/ We furnish below the required information about the deceased customer: (a) Date and Place of Death ____ "
       "(b) Details of Death Certificate No. ____ dated____ Authority____ (copy enclosed). "
       "(Original to be produced for verification) (c) Age ____ Yrs.",
       "<3. I/ We, therefore, submit my/ our Claim for",
       "Tables (g) and (h) of the form are flattened into running text."),
    Sp("sbi.i-b.4.1", "Annex I-B, para 4.1 (undertakings)",
       "4.1 I/ We undertake that (i) I/ We shall hold/ receive the aforesaid amount/ payment in a fiduciary capacity"),
    Sp("sbi.i-b.4.2", "Annex I-B, para 4.2 (declaration about a Will)",
       "4.2 I/ We declare that (Select the applicable option)", None, TICKS),
    Sp("sbi.i-b.4.3", "Annex I-B, para 4.3 (basis of the claim)",
       "4.3 I/ We lodge my/ our claim for the above *balance with accrued interest/ safe deposit",
       "regarding the legal heir(s) of the deceased depositor (copy enclosed).", TICKS),
    Sp("sbi.i-b.6", "Annex I-B, para 6 (documents attached)",
       "6. I/We have attached the following documents for the purpose of settlement of my/ our claim (select the applicable documents):",
       "Letter of disclaimer/ no objection from non-claimant legal heir(s)"),
    Sp("sbi.i-b.fn3", "Annex I-B, footnote 3 (officially valid document)",
       "3 “Officially Valid Document” (OVD) means", "containing details of name and address."),
    Sp("sbi.i-b.note1", "Annex I-B, note 1 (legal document may be called for)",
       "Note :1. ____ Bank is not responsible for any delay in disposal of the claim"),
    Sp("sbi.i-b.note2", "Annex I-B, note 2 (multiple claims or disputes)",
       "2. In case the bank receives multiple claims from legal heirs of the deceased", "kept on hold/ pending."),
    Sp("sbi.i-b.office-use", "Annex I-B, 'For office use' recommendation block",
       "I have made necessary inquiries about the claim made by the claimants & satisfied that the claim can be settled.",
       "*(Strike out if not applicable)", "From the bank's office-use block of the form, not the claimant's part."),
    Sp("sbi.i-b.fn4", "Annex I-B, footnote 4 (thumb impression)",
       "4 In case a claimant is unable to sign", "known to the bank."),
    Sp("sbi.i-c.title", "Annex I-C, title", "Annex I-C BOND OF INDEMNITY/ SURETY*", "without production of Legal Documents)"),
    Sp("sbi.i-c.consideration", "Annex I-C, opening clause",
       "IN CONSIDERATION of your paying or agreeing to pay us,", "or a Succession Certificate to his/ her estate:"),
    Sp("sbi.i-c.indemnity", "Annex I-C, indemnity clause",
       "We, ____, do hereby for", "to the claimant(s) as aforesaid."),
    Sp("sbi.i-c.fn", "Annex I-C, footnote * (surety)",
       "* Surety is applicable only in case of claims above the threshold limit.", "above the threshold limit."),
    Sp("sbi.i-d.title", "Annex I-D, title", "Annex I-D LETTER OF DISCLAIMER/ NO OBJECTION", "applicable to the State)"),
    Sp("sbi.i-d.operative", "Annex I-D, para 2 (disclaimer)",
       "2. With reference to the above account(s)/ safe deposit locker/ safe custody articles, I/ We, the legal heirs of",
       "not to revoke the declaration made herein."),
    Sp("sbi.i-e.title", "Annex I-E, title", "Annex I-E DECLARATION/ AFFIDAVIT", "applicable to the State)"),
    Sp("sbi.i-e.1", "Annex I-E, paras 1 to 3 (declarant and legal heirs)",
       "I, ____ S/D/O ____ residing at ____ do hereby make oath*/ solemnly affirm and say as follows:",
       "on an intestate succession:"),
    Sp("sbi.i-e.4", "Annex I-E, paras 4 to 6 (independent declarant)",
       "4. That I am not related in any manner whatsoever to the deceased", "from a competent Court by them."),
    Sp("sbi.i-e.fn", "Annex I-E, footnote ** (sworn affidavit)",
       "** The declaration is required to be sworn as an affidavit", "above the threshold limit."),
]

S9 = "The policy's contents list numbers this section 9; its heading in the body (\"NON- RESIDENT DEPOSITS\") has no number."

SPECS["hdfc-policy"] = [
    Sp("hdfc.policy.3.i.a", "para 3(i)(a) (operation of a joint account)",
       "a. The Joint Account opened by more than one individual can be operated by single individual or"),
    Sp("hdfc.policy.3.i.b", "para 3(i)(b) (mandates for a joint account)",
       "b. The joint account holders can give any of the following mandates for the disposal of balance in the above accounts:",
       "the amount will be paid to B."),
    # 3(i)(c) is repeated word for word as 5(i)(h); the copy in 5(i)(h) is kept
    Sp("hdfc.policy.3.ii", "para 3(ii) (nomination facility)",
       "The Bank recommends that all depositors avail nomination facility.",
       "Nomination can be modified by the consent of account holder/s."),
    Sp("hdfc.policy.3.iii", "para 3(iii) (addition or deletion of the names of joint account holders)",
       "The first holder cannot be deleted from any account", "except in case of Death of Holder.",
       "Only this sentence of para 3(iii) is kept; the paragraph's other sentences do not mention death."),
    Sp("hdfc.policy.5.i.a", "para 5(i)(a) (deceased account: single depositor)",
       "a. In case of single depositor, the balance outstanding in the account of the deceased depositor"),
    Sp("hdfc.policy.5.i.b", "para 5(i)(b) (deceased account: joint account operated jointly)",
       "b. In a joint deposit account, operated jointly, in the event of death of one of the account holders,"),
    Sp("hdfc.policy.5.i.c", "para 5(i)(c) (deceased account: joint account with a survivor mandate)",
       "c. In a joint deposit account, with mandate for disposal of the balance in the account is either or survivor/"),
    Sp("hdfc.policy.5.i.d", "para 5(i)(d) (deceased account: no nomination and no dispute)",
       "d. In the absence of nomination and when there are no disputes among the claimants,"),
    Sp("hdfc.policy.5.i.e", "para 5(i)(e) (deceased account: premature termination of a term deposit)",
       "e. In case of death of the primary holder of the term deposit prior to the maturity date,"),
    Sp("hdfc.policy.5.i.f", "para 5(i)(f) (deceased account: splitting a term deposit)",
       "f. In case of splitting of the amount of term deposit at the request from the claimant/s of deceased depositors",
       "<g. In the case of Individual current account / sole proprietorship account,"),
    # 5(i)(g) is about current accounts and sole proprietorships (out of scope)
    Sp("hdfc.policy.5.i.h", "para 5(i)(h) (deceased account: joint fixed deposit with a survivorship clause)",
       "h. In case of joint Fixed Deposits with a survivorship clause, the Bank shall be discharged",
       "of one or more Joint depositor."),
    Sp("hdfc.policy.5.ii", "para 5(ii) (settlement of missing persons claims)",
       "As per Indian Evidence Act, 1872 (section 107 and 108) presumption of death can be raised only after",
       "consultation of Legal department of Bank."),
    Sp("hdfc.policy.5.iii.a", "para 5(iii)(a) (interest on a term deposit in a deceased account)",
       "a. In the event of death of the depositor before the date of maturity of deposit"),
    Sp("hdfc.policy.5.iii.b", "para 5(iii)(b) (tax deducted at source on that interest)",
       "b. Tax would be deducted at source from interest payable on term deposits in deceased account",
       "as per guidelines defined in income tax Act, 1961 and amended from time to time."),
    Sp("hdfc.policy.9.B", "para 9(B) (premature liquidation of NRE / NRO / FCNR term deposits: no penalty)",
       "No penalty shall be levied for premature withdrawal of NRE /FCNR term deposits.",
       "<C) RESIDENT FOREIGN CURRENCY (RFC) DEPOSITS", S9),
    Sp("hdfc.policy.9.E", "para 9(E) (interest on an NRE / NRO term deposit in a deceased account)",
       "In case the claimants of an NRE term deposit account of a deceased depositor are residents,",
       "domestic term deposit of similar maturity.", S9),
    Sp("hdfc.policy.9.H", "para 9(H) (interest on an FCNR deposit in a deceased account)",
       "Bank shall pay interest on the FCNR deposits standing in the name(s) of a deceased FCNR(B) as under:",
       "domestic term deposit of similar maturity.", S9),
]

SPECS["hdfc-i-a"] = [
    Sp("hdfc.i-a.title", "Annex I-A, title", "Annex I-A Application Form",
       "(cases with Nomination or Joint Account with survivorship clause)"),
    Sp("hdfc.i-a.decl", "Annex I-A, opening declaration", "Claim as *Nominee/ Survivor for Payment of Balances",
       "not traceable since ____."),
    Sp("hdfc.i-a.2", "Annex I-A, para 2 (information about the deceased)",
       "2. I/ We furnish below the required information about the deceased customer:",
       "<3. I/ We, therefore, submit my/ our Claim as Nominee(s)/ Survivor(s)/ Guardian"),
    Sp("hdfc.i-a.5", "Annex I-A, para 5 (undertakings)",
       "5. I/ We undertake that (i) I/ We shall hold/ receive the aforesaid amount/ articles in a fiduciary capacity",
       "from the balance held by the Deceased in the aforementioned account(s)."),
    Sp("hdfc.i-a.6", "Annex I-A, para 6 (documents attached)",
       "6. I/ We have attached the following documents for the purpose of settlement of my/ our claim:",
       "Nominee(s)/ Survivor(s) making the claim."),
    Sp("hdfc.i-a.fn1", "Annex I-A, footnote 1 (officially valid document)",
       "1 “Officially Valid Document” (OVD) means", "containing details of name and address."),
    Sp("hdfc.i-a.fn2", "Annex I-A, footnote 2 (thumb impression)",
       "2 In case a claimant is unable to sign", "known to the bank."),
    Sp("hdfc.i-a.office-use", "Annex I-A, 'For Official Use of the Bank' sanction block",
       "After proper scrutiny of the claim application, personal interview with the claimant",
       "as recommended by the Personal Banker.", "From the bank's office-use block of the form, not the claimant's part."),
]

SPECS["hdfc-i-b"] = [
    Sp("hdfc.i-b.title", "Annex I-B, title", "Annex I-B Application Form",
       "(cases other than Nomination or Joint Account with survivorship clause)"),
    Sp("hdfc.i-b.decl", "Annex I-B, opening declaration",
       "Claim for Payment of Balances in the *Deposit Accounts/ Release of Contents of Safe Deposit Locker/",
       "not traceable since ____."),
    Sp("hdfc.i-b.2", "Annex I-B, para 2 (information about the deceased and the legal heirs)",
       "2. I/ We furnish below the required information about the deceased customer:",
       "<3. I/ We, therefore, submit my/ our Claim for",
       "Tables (g) and (h) of the form are flattened into running text."),
    Sp("hdfc.i-b.4.1", "Annex I-B, para 4.1 (undertakings)",
       "4.1 I/ We undertake that (i) I/ We shall hold/ receive the aforesaid amount/ payment in a fiduciary capacity"),
    Sp("hdfc.i-b.4.2", "Annex I-B, para 4.2 (declaration about a Will)",
       "4.2 I/ We declare that (Select the applicable option)", None, TICKS),
    Sp("hdfc.i-b.4.3", "Annex I-B, para 4.3 (basis of the claim)",
       "4.3 I/ We lodge my/ our claim for the above *balance with accrued interest/ safe deposit",
       "regarding the legal heir(s) of the deceased depositor (copy enclosed).", TICKS),
    Sp("hdfc.i-b.6", "Annex I-B, para 6 (documents attached)",
       "6. I/ We have attached the following documents for the purpose of settlement of my/ our claim (select the applicable documents):",
       "Letter of disclaimer/ no objection from non-claimant legal heir(s)"),
    Sp("hdfc.i-b.fn1", "Annex I-B, footnote 1 (officially valid document)",
       "1 “Officially Valid Document” (OVD) means", "containing details of name and address."),
    Sp("hdfc.i-b.note1", "Annex I-B, note 1 (legal document may be called for)",
       "Note :1. ____ Bank is not responsible for any delay in disposal of the claim"),
    Sp("hdfc.i-b.note2", "Annex I-B, note 2 (multiple claims or disputes)",
       "2. In case the bank receives multiple claims from legal heirs of the deceased", "kept on hold/ pending."),
    Sp("hdfc.i-b.fn4", "Annex I-B, footnote 4 (thumb impression)",
       "4. In case a claimant is unable to sign", "known to the bank."),
    Sp("hdfc.i-b.office-use", "Annex I-B, 'For Official Use of the Bank' sanction block",
       "After proper scrutiny of the claim application, personal interview with the claimant",
       "as recommended by the Personal Banker.", "From the bank's office-use block of the form, not the claimant's part."),
]

SPECS["hdfc-i-c"] = [
    Sp("hdfc.i-c.title", "Annex I-C, title", "Annex I-C BOND OF INDEMNITY/ SURETY*", "without production of Legal Documents)"),
    Sp("hdfc.i-c.consideration", "Annex I-C, opening clause",
       "IN CONSIDERATION of your paying or agreeing to pay us,", "or a Succession Certificate to his/ her estate:"),
    Sp("hdfc.i-c.indemnity", "Annex I-C, indemnity clause", "We, ____, do hereby for", "to the claimant(s) as aforesaid."),
    Sp("hdfc.i-c.fn", "Annex I-C, footnote * (surety)",
       "* Surety is applicable only in case of claims above the threshold limit.", "above the threshold limit."),
]

SPECS["hdfc-i-d"] = [
    Sp("hdfc.i-d.title", "Annex I-D, title", "Annex I-D LETTER OF DISCLAIMER/ NO OBJECTION", "applicable to the State)"),
    Sp("hdfc.i-d.operative", "Annex I-D, para 2 (disclaimer)",
       "2. With reference to the above account(s)/ safe deposit locker/ safe custody articles, I/ We, the legal heirs of",
       "not to revoke the declaration made herein."),
]

SPECS["hdfc-i-e"] = [
    Sp("hdfc.i-e.title", "Annex I-E, title", "Annex I-E DECLARATION/ AFFIDAVIT", "applicable to the State)"),
    Sp("hdfc.i-e.1", "Annex I-E, paras 1 to 3 (declarant and legal heirs)",
       "I, ____ S/D/O ____ residing at", "on an intestate succession:"),
    Sp("hdfc.i-e.4", "Annex I-E, paras 4 to 6 (independent declarant)",
       "4. That I am not related in any manner whatsoever to the deceased", "from a competent Court by them."),
    Sp("hdfc.i-e.fn", "Annex I-E, footnote ** (sworn affidavit)",
       "** The declaration is required to be sworn as an affidavit", "above the threshold limit."),
]

# ICICI policy: 4.1 (safe deposit lockers) and 5 (locker inventory) are left out (lockers are out of scope);
# 7.3 (current accounts) is left out (current accounts are out of scope); the locker and safe-custody paragraph of 10 is left out.
ICICI_MODE = "accounts with mode of operation as Single / Either or Survivor / Former or Survivor / Anyone or Survivors"
SPECS["icici-policy"] = [
    Sp("icici.policy.title", "Policy title and board approval date",
       "Annexure A approved by board on April 18, 2026", "along with Nomination Rules"),
    Sp("icici.policy.1", "para 1 (introduction)",
       "The deceased claim settlement process of the Bank outlines the guiding principles", "based on the latest RBI guidelines."),
    Sp("icici.policy.2.1.a", "para 2, item 1 (nomination facility): availability and number of nominees",
       "Nomination facility is available on all deposit accounts opened by individuals"),
    Sp("icici.policy.2.1.b", "para 2, item 1 (nomination facility): nomination form, witnesses, changing a nomination, minor nominee",
       "ii. Form for Nomination, cancellation and variation of Nomination needs to be submitted"),
    Sp("icici.policy.2.1.c", "para 2, item 1 (nomination facility): the nominee as trustee of the legal heirs, who can be a nominee",
       "The Bank recommends that all depositors avail nomination facility.", "cannot be nominees for an account."),
    Sp("icici.policy.2.dc.a", "para 2, item 2 (settlement of claims), acceptance of death certificate: issued in India",
       "a) Death Certificates issued by Municipal Authorities/Tahsildar/ Registrar of Births and Deaths"),
    Sp("icici.policy.2.dc.b", "para 2, item 2 (settlement of claims), acceptance of death certificate: issued abroad",
       "b) Death certificate issued abroad: In cases where death has taken place outside India,",
       "Apostilled as per the relevant conventions and treaties"),
    Sp("icici.policy.3.1.1.a.i-iii", f"para 3.1.1(a)(i) to (iii), {ICICI_MODE}: with nomination or survivorship, who is paid",
       "i) In case of accounts where the depositor has registered a nominee", "will be paid to the nominee(s)."),
    Sp("icici.policy.3.1.1.a.iv", f"para 3.1.1(a)(iv), {ICICI_MODE}: with nomination or survivorship, premature closure of a joint term deposit",
       "iv) For Term Deposit - In the event of death of one (or more but not all) of the depositors",
       "is required to settle the FD in favour of the surviving depositor."),
    Sp("icici.policy.3.1.1.a.v-vi", f"para 3.1.1(a)(v) and (vi), {ICICI_MODE}: with nomination or survivorship, NRE, foreign currency and SNRR accounts",
       "v) For NRE/Foreign currency account - In the event of death of the account holder",
       "shall be credited to NRO / NRE account of the nominee."),
    Sp("icici.policy.3.1.1.a.nominees", f"para 3.1.1(a), paragraph after (vi), {ICICI_MODE}: simultaneous and successive nominees",
       "In case of simultaneous nomination, the claim will be settled as per the proportion",
       "only after the death of the nominee in the higher order."),
    Sp("icici.policy.3.1.1.a.docs", f"para 3.1.1(a), {ICICI_MODE}: with nomination or survivorship, documents where a nominee is registered",
       "For settlement where nominee is registered in the account", "d) Acknowledgement Receipt for deposit accounts - Annex 10"),
    Sp("icici.policy.3.1.1.b.threshold", f"para 3.1.1(b), {ICICI_MODE}: without nomination or survivorship, the bank's threshold limit",
       "Bank has fixed a threshold limit of ₹ 2 crores, where the settlement of claims would", "basis simplified documents"),
    Sp("icici.policy.3.1.1.b.i", f"para 3.1.1(b)(i), {ICICI_MODE}: without nomination or survivorship, settlement amount up to ₹ 2 crores, documents",
       "i) For settlement amount up to ₹ 2 crores:"),
    Sp("icici.policy.3.1.1.b.ii", f"para 3.1.1(b)(ii), {ICICI_MODE}: without nomination or survivorship, settlement amount above ₹ 2 crores, documents (two alternative lists)",
       "ii) For settlement amount above ₹ 2 crores:", "is not a party to the claim Annex 5"),
    Sp("icici.policy.3.1.1.c", f"para 3.1.1(c), {ICICI_MODE}: settlement basis a Will without dispute, documents",
       "a) Claim form duly filled in and signed by the claimant(s)-Annex 2 , b) WILL copy",
       "g) Acknowledgement Receipt for deposit accounts - Annex 10"),
    Sp("icici.policy.3.1.1.d", f"para 3.1.1(d), {ICICI_MODE}: settlement of cases involving dispute or contested claims",
       "In case there is a dispute among the legal heirs and/or beneficiaries named in the Will,",
       "Annex 10 Note: No Bond of Surety is required for settlement where Will is provided."),
    Sp("icici.policy.6", "para 6 (settlement of claims in respect of missing persons)",
       "Branches may receive requests for settlements of claims in respect of persons reported",
       "required to be obtained for with or without nomination respectively."),
    Sp("icici.policy.7.1.1-2", "para 7.1 (term deposits), bullets 1 and 2: interest rate, no penal interest on premature closure",
       "• In the event of death of the depositor before the date of maturity of deposit and the claim is submitted before the maturity date",
       "No penal interest is charged on premature closure of deposits."),
    Sp("icici.policy.7.1.3", "para 7.1 (term deposits), bullet 3: tax deducted at source",
       "• Tax would be deducted at source from interest payable on term deposits in deceased account", "amended from time to time."),
    Sp("icici.policy.7.1.4", "para 7.1 (term deposits), bullet 4: claim submitted after maturity for an earlier deceased customer",
       "• Claim submitted post maturity of deposit of earlier deceased customer", "whichever is lower."),
    Sp("icici.policy.7.1.5", "para 7.1 (term deposits), bullet 5: splitting a term deposit",
       "• Penalty on Premature Withdrawal of Domestic Term Deposit", "do not undergo any change"),
    Sp("icici.policy.7.1.6-7", "para 7.1 (term deposits), bullets 6 and 7: NRE and FCNR term deposits",
       "• In case the claimant(s) of an NRE term deposit account of a deceased depositor",
       "and without charging penalty for pre-payment."),
    Sp("icici.policy.7.1.8", "para 7.1 (term deposits), bullet 8: depositor dies before maturity, deposit claimed after maturity",
       "• In case the depositor dies before the date of maturity of the deposit, but the amount of the deposit is claimed after the date of maturity",
       "remained with the bank beyond the date of maturity."),
    Sp("icici.policy.7.1.9-10", "para 7.1 (term deposits), bullets 9 and 10: RFC Account Scheme, conversion of maturity proceeds into rupees",
       "• In case of death of the depositor after the date of maturity of the deposit,", "domestic term deposit of similar maturity."),
    Sp("icici.policy.7.1.11", "para 7.1 (term deposits), bullet 11: no penalty on premature withdrawal on account of deceased claim settlement",
       "• There is no Penalty on Premature withdrawal of Fixed Deposit on account of deceased claim settlement.",
       "on account of deceased claim settlement."),
    Sp("icici.policy.7.2", "para 7.2 (savings account): interest",
       "The savings account interest rate fixed by the Bank will be paid to claimant.", "will be paid to claimant."),
    Sp("icici.policy.7.4", "para 7.4 (staff savings account): additional interest",
       "The additional interest will be paid on deposit account which belongs to the spouse of",
       "admissible to deceased member of the bank’s staff."),
    Sp("icici.policy.8.a", "para 8 (treatment of flows in the name of the deceased depositor): estate account",
       "In case of a resident/domestic account, if the claimant(s) are expecting to receive funds", "as stated in Probated Will."),
    Sp("icici.policy.8.b", "para 8 (treatment of flows in the name of the deceased depositor): credits received after settlement",
       "Post settlement of the deposit account(s), in case any credit is received in the name of a",
       "intimate the nominee(s)/ survivor(s)/ legal heir(s)."),
    Sp("icici.policy.9", "para 9 (time norms for settlement of claims)",
       "Bank will settle the claims in respect of deceased depositors accounts/ safe deposit lockers/",
       "updated in Form Centre section"),
    Sp("icici.policy.10", "para 10 (compensation for delay in deceased claim settlement): deposit accounts",
       "Banks to settle the deceased claim with respect to deposits accounts (Saving, current, term deposit etc.)",
       "from the date of receipt of required documents."),
    Sp("icici.policy.11", "para 11 (claim forms available in branches and on the bank's website)",
       "Standardise forms and all other relevant documents are available in branches",
       "without having to visit the branch for obtaining such forms."),
    Sp("icici.policy.note", "closing note (schemes the policy does not apply to)",
       "Note: These guidelines do not apply to government savings programs",
       "in accordance with the terms of the relevant schemes"),
]

SPECS["icici-annex-1"] = [
    Sp("icici.annex1.title", "Annex 1, title",
       "Annex 1- Claim form for Accounts with nominee / survivorship clause",
       "(cases with Nomination or Joint Account with survivorship clause)"),
    Sp("icici.annex1.decl", "Annex 1, opening declaration", "Claim as *Nominee/ Survivor for Payment of Balances",
       "not traceable since ."),
    Sp("icici.annex1.1", "Annex 1, para 1 (information about the deceased)",
       "1. I/ We furnish below the required information about the deceased customer:", "State: Country:"),
    Sp("icici.annex1.3", "Annex 1, para 3 (undertakings)",
       "3. I/ We undertake that (i) I/ We shall hold/ receive the aforesaid amount/ articles in a fiduciary capacity",
       "from the balance held by the Deceased in the aforementioned account(s)."),
    Sp("icici.annex1.4", "Annex 1, para 4 (documents attached)",
       "4. I/ We have attached the following documents for the purpose of settlement of my/ our claim:",
       "Survivor(s) making the claim."),
    Sp("icici.annex1.ovd", "Annex 1, note on officially valid documents",
       "Note: “Officially Valid Document” (OVD) means", "containing details of name and address."),
    Sp("icici.annex1.thumb", "Annex 1, note on thumb impression",
       "Note: In case a claimant is unable to sign", "witness known to the bank."),
    Sp("icici.annex1.office-use", "Annex 1, 'For Office Use' verification block",
       "I have verified the claim request received from nominee(s) /survivor(s)", "The claim may be paid to the applicant(s).",
       "From the bank's office-use block of the form, not the claimant's part."),
]

SPECS["icici-annex-2"] = [
    Sp("icici.annex2.title", "Annex 2, title and when it applies",
       "Annex 2 - Application Form For Deceased Claim Settlement /Missing Person", "Are Deceased And No Nominee Is Registered"),
    Sp("icici.annex2.set1", "Annex 2, Set 1 (documents for all cases)",
       "Set 1 : Mandatory Documents To Be Provided By Claimant (Applicable For All Cases)", None, BOXES),
    Sp("icici.annex2.set2.a", "Annex 2, Set 2 A (with a Will)",
       "Set 2 : Scenario Wise Additional Documents Required To Be Provided By Claimant A) With Will", None, BOXES),
    Sp("icici.annex2.set2.b", "Annex 2, Set 2 B (without a Will, up to ₹2 crore)",
       "B) Without Will Settlement Amount is Upto ₹2 Crores", None, BOXES),
    Sp("icici.annex2.set2.c", "Annex 2, Set 2 C (without a Will, above ₹2 crore)",
       "C) Without Will Settlement Amount is Above ₹2 Crores", "<Set 3 : For Safe Deposit Locker/Articles In Safe Custody", BOXES),
    Sp("icici.annex2.5.1", "Annex 2, para 5.1 (declaration and undertaking)",
       "5.1 Declaration and Undertaking I/ We declare that [Select the applicable option]",
       "(v) The facts stated above are true and correct to the best of my/our knowledge and belief", TICKS),
    Sp("icici.annex2.thumb", "Annex 2, note on thumb impression",
       "(Note : In case a Claimant unable to sign", "witness known to the Bank)"),
    Sp("icici.annex2.note1", "Annex 2, note 1 (legal document may be called for)",
       "Note 1: Bank is not responsible for any delay in disposal of the claim"),
    Sp("icici.annex2.note2", "Annex 2, note 2 (multiple claims or disputes)",
       "Note 2: In case the bank receives multiple claims from legal heirs of the deceased", "kept on hold / pending."),
]

SPECS["icici-annex-3-surety"] = [
    Sp("icici.annex3.title", "Annex 3, title", "Annex 3 - Bond of indemnity / Surety for Deposit accounts",
       "without production of Legal Documents)"),
    Sp("icici.annex3.consideration", "Annex 3, opening clause",
       "IN CONSIDERATION of your paying or agreeing to pay us,", "or a Succession Certificate to his/ her estate:"),
    Sp("icici.annex3.indemnity", "Annex 3, indemnity clause", "We, , do hereby for", "to the claimant(s) as aforesaid."),
    Sp("icici.annex3.surety-note", "Annex 3, note on when surety applies",
       "Surety is applicable for cases where the settlement amount is above the threshold limit", "(2 Crore and above)"),
    Sp("icici.annex3.surety-fn", "Annex 3, footnote * (surety)",
       "* Surety is applicable only in case of claims above the threshold limit.", "above the threshold limit."),
]

SPECS["icici-annex-4"] = [
    Sp("icici.annex4.title", "Annex 4, title", "Annex 4 - Letter of disclaimer / No objection", "applicable to the State)"),
    Sp("icici.annex4.operative", "Annex 4, para 2 (disclaimer)",
       "2. With reference to the above account(s)/ safe deposit locker/ safe custody articles, I/ We, the legal heirs",
       "not to revoke the declaration made herein."),
]

SPECS["icici-annex-5"] = [
    Sp("icici.annex5.title", "Annex 5, title", "Annex 5 - Declaration / Affidavit", "applicable to the State)"),
    Sp("icici.annex5.1", "Annex 5, paras 1 to 3 (declarant and legal heirs)",
       "I, S/D/O residing at do hereby make oath*/solemnly affirm and say as follows:", "on an intestate succession:"),
    Sp("icici.annex5.4", "Annex 5, paras 4 to 6 (independent declarant)",
       "4. That I am not related in any manner whatsoever to the deceased", "from a competent Court by them."),
    Sp("icici.annex5.fn", "Annex 5, footnote ** (sworn affidavit)",
       "** The declaration is required to be sworn as an affidavit", "above the threshold limit."),
]

SPECS["icici-annex-16"] = [
    Sp("icici.annex16.title", "Annexure 16, title and use",
       "Annexure 16-NOC from legal heirs for premature closure of Term Deposits by Surviving holder", "where one holder is deceased."),
    Sp("icici.annex16.noc", "Annexure 16, no objection and confirmation of the legal heirs",
       "With reference to the above mentioned Term Deposit account (s), I/We the following legal heirs"),
    Sp("icici.annex16.undertaking", "Annexure 16, understanding, undertaking and indemnity",
       "I/We also understand that due to me/us permitting the premature closure", "shall survive the closure of the account."),
]
# -- specs end --


def cut(sid, flat, specs):
    pos = []
    for sp in specs:
        a = norm(sp.start)
        n = flat.count(a)
        if n != 1:
            fail(f"{sid} {sp.id}: start anchor found {n} times: {a[:80]!r}")
        pos.append(flat.index(a))
    if any(b <= a for a, b in zip(pos, pos[1:])):
        fail(f"{sid}: start anchors are not in strictly increasing document order")
    out = []
    for i, sp in enumerate(specs):
        st = pos[i]
        nxt = pos[i + 1] if i + 1 < len(specs) else None
        if sp.end is None:
            if nxt is None:
                fail(f"{sid} {sp.id}: the last passage needs an explicit end")
            en = nxt
        else:
            lt = sp.end.startswith("<")
            e = norm(sp.end[1:] if lt else sp.end)
            j = flat.find(e, st + 1 if lt else st)
            if j < 0:
                fail(f"{sid} {sp.id}: end phrase not found after start: {e[:80]!r}")
            en = j if lt else j + len(e)
            stop = nxt if nxt is not None else len(flat)
            if flat.count(e, st, stop) > 1:
                print(f"NOTE {sid} {sp.id}: end phrase occurs more than once before the next passage; the first is used")
        if nxt is not None and en > nxt:
            fail(f"{sid} {sp.id}: ends after the next passage starts")
        text = flat[st:en].strip()
        if not text or text not in flat:
            fail(f"{sid} {sp.id}: empty or not a contiguous piece of the source")
        out.append(dict(id=sp.id, source=sid, locator=sp.loc, text=text, **({"note": sp.note} if sp.note else {})))
    return out


# ---------------------------------------------------------------- build
def derive(corpus, verbose=False):
    raw = corpus / "raw"
    used = {"rbi-170md-web-page"}
    passages = rbi_extra(raw / SRC["rbi-170md-web-page"]["file"])  # paras 4(1) and 178-180 come before 264-325 in the document
    paras, heads = rbi_paras(raw / SRC["rbi-170md-web-page"]["file"])
    if verbose:
        for q in passages:
            print(f"  EXTRA {q['id']} {q['path']}: {q['text'][:100]!r}")
        print("RBI headings found:")
        for n, h in heads:
            print(f"  before para {n}: {h}")
        for q in paras:
            why = rbi_reason(q["n"])
            if why:
                print(f"  DROP {q['n']} ({why}): {' '.join(q['lines'])[:150]!r}")
    for q in paras:
        if rbi_reason(q["n"]) is None:
            passages.append(dict(id=f"rbi.{q['n']}", source="rbi-170md-web-page", locator=f"para {q['n']}",
                                 path=q["path"], text="\n".join(q["lines"])))
    for sid, specs in SPECS.items():
        lines, log, drop = pdf_lines(raw, sid)
        flat = " ".join(lines)
        if verbose:
            print(sid, len(lines), "lines;", "; ".join(log))
        if sid == "hdfc-policy" and HDFC_FOOT in flat:
            fail("HDFC page footer survived cleaning")
        passages += cut(sid, flat, specs)
        used.add(sid)
    ids = [p["id"] for p in passages]
    if len(ids) != len(set(ids)):
        fail("duplicate passage ids: " + ", ".join(sorted({i for i in ids if ids.count(i) > 1})))
    sources = {sid: dict(title=SRC[sid]["title"], asOf=SRC[sid]["asOf"], asOfBasis=SRC[sid]["asOfBasis"],
                         url=SRC[sid]["url"], file="corpus/raw/" + SRC[sid]["file"], sha256=sha(raw / SRC[sid]["file"]))
               for sid in SRC if sid in used}
    return dict(retrieved=RETRIEVED, extractor=extractor(), sources=sources, passages=passages)


def report(data):
    ps = data["passages"]
    chars = sum(len(p["text"]) for p in ps)
    words = sum(len(p["text"].split()) for p in ps)
    print(f"\n{len(ps)} passages from {len(data['sources'])} sources; {chars:,} characters, {words:,} words; "
          f"about {chars * 2 // 9:,} to {chars * 2 // 7:,} tokens (an estimate: characters / 4.5 to / 3.5; no tokenizer was run)")
    census = {}
    for p in ps:
        for ch in p["text"]:
            if ord(ch) > 126 or (ord(ch) < 32 and ch != "\n"):
                census[ch] = census.get(ch, 0) + 1
        if len(p["text"]) < 40 or len(p["text"]) > 6000:
            print(f"LENGTH {p['id']}: {len(p['text'])}")
        if "`" in p["text"]:
            fail(f"backtick in {p['id']}: an unconverted rupee sign?")
        if re.search(r"\(\w \)", p["text"]):
            fail(f"space inside one-letter brackets in {p['id']}: a pdftotext spacing artefact?")
        for m in re.finditer(r"[a-z]\d", p["text"]):
            print(f"GLUED DIGIT {p['id']}: ...{p['text'][max(0, m.start() - 20):m.end() + 15]!r}")
        for m in re.finditer(r"\w- [a-z]", p["text"]):
            print(f"HYPHEN+SPACE {p['id']}: ...{p['text'][max(0, m.start() - 20):m.end() + 15]!r}")
    print("non-ASCII census:", {f"U+{ord(c):04X} {c}": n for c, n in sorted(census.items())})
    bad = [c for c in census if c == "�" or 0xE000 <= ord(c) <= 0xF8FF]
    if bad:
        fail("replacement or private-use glyphs in passage text: " + repr(bad))
    print()
    for p in ps:
        t = p["text"]
        print(f"{p['id']}  [{len(t)}]  {p['locator']}\n    {t[:90]!r}\n    ...{t[-90:]!r}")


def dump(corpus, out):
    raw = corpus / "raw"
    out.mkdir(parents=True, exist_ok=True)
    for sid, s in SRC.items():
        if s["kind"] == "html":
            paras, heads = rbi_paras(raw / s["file"])
            (out / (sid + ".txt")).write_text(rbi_dump(paras), encoding="utf-8", newline="\n")
            print(sid, len(paras), "paragraphs;", len(heads), "headings")
            for n, h in heads:
                print(f"  before para {n}: {h}")
            continue
        lines, log, drop = pdf_lines(raw, sid)
        (out / (sid + ".txt")).write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
        print(sid, len(lines), "lines;", "; ".join(log), "; removed:", drop)
        if sid == "sbi-forms":
            for i, l in enumerate(lines):
                if "`" in l:
                    print("  backtick left:", repr(l[:100]))


def main():
    if len(sys.argv) < (4 if sys.argv[2:3] == ["--dump"] else 3):
        sys.exit(__doc__)
    corpus, mode = Path(sys.argv[1]), sys.argv[2]
    if mode == "--dump":
        dump(corpus, Path(sys.argv[3]))
    elif mode == "--build":
        data = derive(corpus, verbose=True)
        report(data)
        (corpus / "passages.json").write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
        print("\nwrote", corpus / "passages.json")
    elif mode == "--check":
        new = derive(corpus)
        old = json.loads((corpus / "passages.json").read_text(encoding="utf-8"))
        new.pop("extractor"), old.pop("extractor", None)
        print("passages.json matches a fresh build" if new == old else "passages.json DIFFERS from a fresh build")
        sys.exit(0 if new == old else 1)
    else:
        sys.exit("unknown mode " + mode)


if __name__ == "__main__":
    main()
