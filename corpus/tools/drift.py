"""Source drift check: do the live documents still say what the saved copies say?
Usage: python -I -X utf8 corpus/tools/drift.py <repo_dir> [--icici DIR] [--out FILE] [--no-olostep]
Writes docs/DRIFT-<date>.md (or --out) and exits 0 when nothing needs a person, 1 when something does.

Three looks at every bank source, each independent of the others:
  1. A plain download (the control). The bytes are hashed and compared with corpus/passages.json. If they differ, every
     passage is read again from the new file with PyMuPDF (the same check as crosscheck.py) and each change is named.
  2. A second reader (Olostep, a scraping API; SBI and HDFC only). It reads the live PDF with its own PDF reader and every
     passage must be found in its words, in order, with the same numbers. This is a cross-check, not the control: it says
     whether a second reader sees the same document, not whether the file changed.
  3. The listing page where each bank publishes its claim documents (read through Olostep). A document published at a new
     address is invisible to 1 and 2; here it shows up as a new link.
RBI is never fetched (its host blocks scripts). ICICI is never fetched either (its robots file disallows PDFs); copies that a
person downloaded by hand are compared when --icici DIR is given. The key is read from OLOSTEP_API_KEY and is never printed.
"""
import argparse
import hashlib
import importlib.util
import json
import os
import re
import sys
import time
import urllib.request
from collections import Counter
from datetime import date
from pathlib import Path
from urllib.parse import unquote, urlsplit

import pymupdf

_spec = importlib.util.spec_from_file_location("crosscheck", Path(__file__).resolve().with_name("crosscheck.py"))
cc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cc)

UA = "Mozilla/5.0 (compatible; page-reader/1.0)"
MAX_BYTES = 40_000_000
OLOSTEP = "https://api.olostep.com/v1/scrapes"
LIVE_HOSTS = {"sbi.bank.in", "www.hdfc.bank.in"}  # hosts whose PDFs this tool may download and send to the second reader
NOT_FETCHED = {
    "www.icici.bank.in": "ICICI's robots file disallows PDFs; copies downloaded by hand are compared (--icici DIR)",
    "www.rbi.org.in": "RBI's host blocks scripts; check by hand",
}

# Passages whose second reading differs although the document does not. Looked at on 2026-12-01, each against the letters
# of the second reader's text. The download check is the one that decides.
READER_ARTEFACTS = {
    "sbi.i-e.1": "the second reader runs two words together",
    "hdfc.policy.3.i.b": "the second reader leaves the page footer inside the paragraph",
}


# ---- network ---------------------------------------------------------------------------------------------------------

def retry(fn, wait=3.0):
    """Two tries: a download that times out once usually works the second time."""
    try:
        return fn()
    except OSError:
        time.sleep(wait)
        return fn()


def fetch(url):
    def once():
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/pdf,*/*"})
        with urllib.request.urlopen(req, timeout=60) as r:
            body = r.read(MAX_BYTES + 1)
        if len(body) > MAX_BYTES:
            raise ValueError("larger than the size cap")
        return body

    return retry(once)


def make_scrape(key):
    """scrape(url, links=False) -> {"markdown", "links", "credits", "from_cache"} through Olostep. The key is only in a header."""
    def scrape(url, links=False):
        fields = {"url_to_scrape": url, "formats": ["markdown"]}
        if links:
            fields["links_on_page"] = {}

        def once():
            req = urllib.request.Request(
                OLOSTEP, data=json.dumps(fields).encode(), method="POST",
                headers={"Authorization": "Bearer " + key, "Content-Type": "application/json", "Accept": "application/json", "User-Agent": UA})
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.loads(r.read())

        data = retry(once)
        res = data.get("result") or {}
        return {"markdown": res.get("markdown_content") or "", "links": res.get("links_on_page") or [],
                "credits": data.get("credits_consumed") or 0, "from_cache": bool(data.get("from_cache"))}

    return scrape


# ---- the second reader -----------------------------------------------------------------------------------------------

MARK = re.compile(r"(?m)^[ \t>*#|-]*\(?[0-9A-Za-z]{1,4}[.)]\s+")  # a list or footnote number at the start of a line


def _tokens(text):
    """(word, start, end) for every run of letters longer than two: the readers disagree about the rest (markup, spacing, bullets)."""
    return [(m.group().lower(), m.start(), m.end()) for m in re.finditer(r"[^\W\d_]+", text) if len(m.group()) > 2]


def _numbers(text):
    """Numbers of two or more digits. One-digit numbers are mostly list and footnote numbers, which the readers number differently."""
    return Counter(re.findall(r"\d{2,}", MARK.sub(" ", text)))


def reader_of(md):
    """read(passage) -> ("ok", []) | ("numbers differ", [numbers the passage has and the document does not]) | ("not found", [])."""
    md = md.replace("\\", " ")
    toks = _tokens(md)
    joined = " " + " ".join(t[0] for t in toks) + " "

    def read(passage):
        words = [t[0] for t in _tokens(passage.replace("\\", " "))]
        pos = joined.find(" " + " ".join(words) + " ") if words else -1
        if pos < 0:
            return "not found", []
        k = joined.count(" ", 0, pos)  # index of the first matching word
        missing = _numbers(passage) - _numbers(md[toks[k][1]:toks[k + len(words) - 1][2]])
        return ("numbers differ", sorted(missing)) if missing else ("ok", [])

    return read


# ---- the listing pages -----------------------------------------------------------------------------------------------

def _path(url):
    return unquote(urlsplit(url).path).lower()


def _name(url):
    """The document's own file name: the last path part that ends in .pdf, else the last part ("+" is a space in SBI's links)."""
    parts = [unquote(p).replace("+", " ") for p in urlsplit(url).path.split("/") if p]
    return next((p for p in reversed(parts) if p.lower().endswith(".pdf")), parts[-1] if parts else url)


def link_changes(links, known, scope, set_aside):
    """Compare the document links on a listing page with the corpus's own URLs.
    scope: regex on a link's lower-cased path that picks the document links; set_aside: {path fragment: why} for documents
    a person looked at and does not use. -> {"found": [known urls linked], "missing": [known urls not linked],
    "set_aside": [(url, why)], "new": [urls that are none of these]}"""
    inside = []
    for u in links:
        if scope.search(_path(u)) and u not in inside:
            inside.append(u)
    found, aside, new = [], [], []
    for u in inside:
        hit = next((k for k in known if _path(u).startswith(_path(k))), None)
        why = next((w for frag, w in set_aside.items() if frag.lower() in _path(u)), None)
        if hit:
            if hit not in found:
                found.append(hit)
        elif why:
            aside.append((u, why))
        else:
            new.append(u)
    return {"found": found, "missing": [k for k in known if k not in found], "set_aside": aside, "new": new}


# (name, listing page, scope of the document links, the corpus sources it should link, set-aside documents)
# A set-aside entry is {path fragment: why}: a person looked at that document on 2026-12-01 and the corpus does not use it.
LISTINGS = [
    ("SBI", "https://sbi.bank.in/web/personal-banking/information-services/deceased-settlement", re.compile(r"\.pdf(/|$)"), ("sbi-forms",), {}),
    ("HDFC, claim forms", "https://www.hdfc.bank.in/resources/forms-centre/forms-centre-personal", re.compile(r"(death|deceas|claim).*\.pdf$"),
     ("hdfc-i-a", "hdfc-i-b", "hdfc-i-c", "hdfc-i-d", "hdfc-i-e"),
     {"mutual-funds-transmission-of-units": "forms for mutual fund units, out of scope"}),
    ("HDFC, policy", "https://www.hdfc.bank.in/content/hdfcbankpws/in/en/personal-banking/interest-rates.html", re.compile(r"polic.*\.pdf$"),
     ("hdfc-policy",), {}),
    ("ICICI", "https://www.icici.bank.in/deceased-claim-policy-and-forms", re.compile(r"\.pdf$"),
     ("icici-policy", "icici-annex-1", "icici-annex-2", "icici-annex-3-surety", "icici-annex-4", "icici-annex-5", "icici-annex-16"),
     {"annex-3-bond-of_indemnity": "the bond without surety: image only, listed in corpus/SOURCES.md, no passage taken from it",
      "annex-10-": "acknowledgement receipt: listed in corpus/SOURCES.md, no passage taken from it",
      "annex-6-": "lockers, out of scope, not downloaded", "annex-8-": "lockers, out of scope, not downloaded"}),
]


# ---- the download check ----------------------------------------------------------------------------------------------

def compare_download(sid, saved_sha, data, passages):
    """{"status": "same"} when the bytes are the saved ones; else every passage read again from the new bytes."""
    sha = hashlib.sha256(data).hexdigest()
    if sha == saved_sha:
        return {"status": "same"}
    doc = pymupdf.open(stream=data, filetype="pdf")
    source = " ".join(cc.read("\n".join("\n".join(cc.page_blocks(page, sid)[0]) for page in doc), sid))
    todo = [p for p in passages if p["id"] not in cc.VISUAL]
    bad = {p["id"]: why for p in todo if (why := cc.check_passage(p["text"], source))}
    return {"status": "changed", "sha": sha[:12], "bad": bad, "visual": [p["id"] for p in passages if p["id"] in cc.VISUAL], "total": len(todo)}


# ---- the run ---------------------------------------------------------------------------------------------------------

RANK = {"ok": 0, "numbers differ": 1, "not found": 2}


def _second(url, ps, scrape, results, readings=3):
    """The second reader's verdict for every passage. Its PDF conversion varies from call to call (on 2026-12-01 the same unchanged file
    came back once with letters missing at line ends), so a passage it cannot find is looked for in up to two more readings: a passage
    found in any reading counts as found. A changed passage is in no reading, so this costs the check nothing."""
    if scrape is None:
        return {"status": "skipped", "why": "no Olostep key"}
    best, used = {}, 0
    while used < readings:
        try:
            out = scrape(url)
        except Exception as e:  # a failed look is a finding, not a crash
            if used == 0:
                return {"status": "error", "why": type(e).__name__}
            break  # a later reading failed: keep what the earlier ones found
        used += 1
        results["credits"] += out["credits"]
        results["cached"] += out["from_cache"]
        read = reader_of(out["markdown"])
        for p in ps:
            if p["id"] not in cc.VISUAL:
                v = read(p["text"])
                if p["id"] not in best or RANK[v[0]] < RANK[best[p["id"]][0]]:
                    best[p["id"]] = v
        if all(v[0] == "ok" or k in READER_ARTEFACTS for k, v in best.items()):
            break
    return {"status": "ok", "total": len(best), "ok": sum(v[0] == "ok" for v in best.values()), "readings": used,
            "numbers": {k: v[1] for k, v in best.items() if v[0] == "numbers differ"},
            "not_found": [k for k, v in best.items() if v[0] == "not found"]}


def run(data, get, scrape, icici_files=None, listings=None):
    """get(url) -> bytes; scrape(url, links=False) -> dict (None: no second reader); icici_files: {file name: bytes} or None."""
    listings = LISTINGS if listings is None else listings
    sources, by = data["sources"], {}
    for p in data["passages"]:
        by.setdefault(p["source"], []).append(p)
    results = {"sources": [], "listings": [], "credits": 0, "cached": 0}
    for sid, src in sources.items():
        url, ps = src["url"], by.get(sid, [])
        host = urlsplit(url).netloc.lower()
        entry = {"sid": sid, "host": host, "url": url, "second": None}
        if host in LIVE_HOSTS:
            try:
                entry["download"] = compare_download(sid, src["sha256"], get(url), ps)
            except Exception as e:
                entry["download"] = {"status": "error", "why": type(e).__name__}
            entry["second"] = _second(url, ps, scrape, results)
        else:
            copy = (icici_files or {}).get(unquote(urlsplit(url).path).rsplit("/", 1)[-1].lower()) if host == "www.icici.bank.in" else None
            if copy is not None:
                entry["download"] = compare_download(sid, src["sha256"], copy, ps)
            elif icici_files is not None and host == "www.icici.bank.in":
                entry["download"] = {"status": "not fetched", "why": "no copy of this file in the folder given"}
            else:
                entry["download"] = {"status": "not fetched", "why": NOT_FETCHED.get(host, "this host is not on the list of hosts the tool may fetch")}
        results["sources"].append(entry)
    for name, url, scope, sids, aside in listings:
        entry = {"name": name, "url": url, "links": None, "why": None}
        if scrape is None:
            entry["why"] = "no Olostep key"
        else:
            try:
                out = scrape(url, links=True)
                results["credits"] += out["credits"]
                results["cached"] += out["from_cache"]
                entry["links"] = link_changes(out["links"], [sources[s]["url"] for s in sids if s in sources], scope, aside)
            except Exception as e:
                entry["why"] = type(e).__name__
        results["listings"].append(entry)
    return results


def needs_a_person(results):
    """What a person has to look at before the corpus can be called current. Gaps (not fetched, skipped) are not listed here."""
    out = []
    for s in results["sources"]:
        d, r = s["download"], s["second"] or {}
        if d["status"] == "changed":
            out.append(f"{s['sid']}: the file changed ({len(d['bad'])} of {d['total']} passages differ)")
        elif d["status"] == "error":
            out.append(f"{s['sid']}: the download failed ({d['why']})")
        if r.get("status") == "error":
            out.append(f"{s['sid']}: the second reader failed ({r['why']})")
        if r.get("status") == "ok":
            odd = [k for k in r["not_found"] if k not in READER_ARTEFACTS]
            if odd or r["numbers"]:
                out.append(f"{s['sid']}: the second reader disagrees on {sorted(odd + list(r['numbers']))}")
    for item in results["listings"]:
        if item["links"] is None and item["why"] != "no Olostep key":
            out.append(f"{item['name']}: the listing page could not be read ({item['why']})")
        elif item["links"]:
            if item["links"]["new"]:
                out.append(f"{item['name']}: new on the listing page: " + ", ".join(_name(u) for u in item["links"]["new"]))
            if item["links"]["missing"]:
                out.append(f"{item['name']}: no longer on the listing page: " + ", ".join(_name(u) for u in item["links"]["missing"]))
    return out


# ---- the report ------------------------------------------------------------------------------------------------------

# Documents found on the banks' own sites that the corpus does not use. Not generated: written down by hand.
# (title, address, what it is and why it matters). Found on 2026-12-01 by a search of each bank's own site.
NOT_IN_CORPUS = [
    ("SBI, Policy on Depositors' Rights, version 7.0",
     "https://sbi.bank.in/documents/53471/263971/12052026_Policy+on+Depositors+Rights+version+7.0.pdf/202192d7-3d17-5fe8-d314-cd180efb48d8?t=1778571575029",
     "the first page gives an issue date of 01.04.2026 and the file name carries 12 May 2026; an older edition (22 Jan 2026) is also on the "
     "site. Its section 25 is SBI's own text on settling the balances of deceased customers' accounts: a period of not more than 15 days "
     "from receipt of the claim, and a central claim portal reached from the bank's customer-care page (Raise request, then Deceased claim "
     "processing). Only that section was looked at."),
    ("SBI, deceased-settlement page, online lodging",
     "https://sbi.bank.in/web/personal-banking/information-services/deceased-settlement",
     "the page says a claim for deposit accounts and lockers can be lodged by branch visit or in online mode, through the bank's website "
     "under Customer Care. The corpus holds only the RBI sentence that a bank may offer online lodgement (`rbi.318`); it has no statement "
     "that SBI does, so the app cannot say that SBI does."),
    ("HDFC Bank, Deceased Claim Process for Accounts and Deposits (March 2026)",
     "https://www.hdfc.bank.in/content/dam/hdfcbankpws/in/en/personal-banking/discover-products/our-corporate-commitment/"
     "Deceased_Claim_Process_CASA_and_Deposits.pdf",
     "the bank's own process note for its branches, dated March 2026. Only the points below were looked at. It gives no amount for the "
     "surety threshold and sends the branch to the bank's delegation of powers, which fits the app showing RBI's figure for HDFC. One section "
     "sets the time for a claim at 15 calendar days when the account has a survivor or a nominee and 1 month when it has none, while other "
     "places in the same note say 15 calendar days once the documents are complete; the app's time comes from RBI's text (`rbi.319`) alone. "
     "It says probate of a will is required only in Mumbai, Kolkata and Chennai; the corpus says nothing about cities. It also describes "
     "claims from abroad and from missing persons, and says the bank pays compensation for a delay it caused."),
    ("SBI, FAQ page on deceased accounts",
     "https://sbi.bank.in/web/faq-s/faq-deceased-accounts",
     "the copy read carries no date. Its answer on the papers for a claim settled without legal representation divides claims at "
     "\u20b95.00 lakh (principal plus interest) and asks for sureties above that. The claim forms the app uses (file name of 18 Dec 2025) "
     "say sureties are waived up to \u20b915,00,000, and RBI's limit is \u20b915 lakh or a higher figure the bank fixes (`rbi.283`), so SBI's "
     "own pages disagree and nothing on them shows which is newer. The app follows the forms and RBI and says whose words they are. "
     "A family may still be told \u20b95 lakh at a branch."),
]


def render(results, today):
    lines = [f"# Source drift check, {today}", "",
             "Generated by `corpus/tools/drift.py` from a real run on the date above. The only parts written by hand are the reasons "
             "for the documents set aside, the list of documents found by a search of the banks' own sites, and the note on what this cannot show.", ""]
    todo = needs_a_person(results)
    gaps = [s["sid"] for s in results["sources"] if s["download"]["status"] == "not fetched"]
    lines += ["## Verdict", "", ("Nothing the checks could see needs a person." if not todo else "A person has to look at:"), ""]
    lines += [f"- {t}" for t in todo] + ([""] if todo else [])
    if gaps:
        lines += ["Not compared in this run (see the end of this page): " + ", ".join(f"`{g}`" for g in gaps) + ".", ""]
    lines += ["## Sources", "", "| Source | Host | Download (the control) | Second reader (Olostep) |", "|---|---|---|---|"]
    details = []
    for s in results["sources"]:
        d, r = s["download"], s["second"]
        if d["status"] == "same":
            dl = "unchanged (same bytes as the saved copy)"
        elif d["status"] == "changed":
            dl = f"**CHANGED**: new file {d['sha']}; " + (f"{len(d['bad'])} of {d['total']} passages differ" if d["bad"] else "every passage's words are still found, only the file differs")
            details += [f"- `{s['sid']}`, `{pid}`: {why[0][:220]}" for pid, why in d["bad"].items()]
            if d["visual"]:
                details.append(f"- `{s['sid']}`: {len(d['visual'])} passages laid out as boxes need a person's comparison with the page: {', '.join(d['visual'])}")
        elif d["status"] == "error":
            dl = f"error: {d['why']}"
        else:
            dl = f"not fetched: {d['why']}"
        if r is None:
            sec = "not used for this host"
        elif r["status"] != "ok":
            sec = f"{r['status']}: {r['why']}"
        else:
            known = [k for k in r["not_found"] if k in READER_ARTEFACTS]
            odd = [k for k in r["not_found"] if k not in READER_ARTEFACTS]
            sec = f"{r['ok']} of {r['total']} found, same numbers" + (f" (after {r['readings']} readings: the converter varies between calls)" if r["readings"] > 1 else "")
            if r["numbers"]:
                sec += f"; numbers differ in {', '.join(f'`{k}`' for k in r['numbers'])}"
            if odd:
                sec += f"; **not found (unexplained)**: {', '.join(f'`{k}`' for k in odd)}"
            if known:
                sec += "; not found, known reader difference: " + ", ".join(f"`{k}` ({READER_ARTEFACTS[k]})" for k in known)
        lines.append(f"| `{s['sid']}` | `{s['host']}` | {dl} | {sec} |")
    if details:
        lines += ["", "### What differs", ""] + details
    lines += ["", "## Listing pages", ""]
    for item in results["listings"]:
        lines.append(f"**{item['name']}**: `{item['url']}`")
        links = item["links"]
        if links is None:
            lines += [f"- not read: {item['why']}", ""]
            continue
        lines.append(f"- linked: {len(links['found'])} of the corpus's documents" + (f"; **no longer linked: {', '.join(_name(u) for u in links['missing'])}**" if links["missing"] else ""))
        lines.append("- new document links: " + (", ".join(f"**{_name(u)}**" for u in links["new"]) if links["new"] else "none"))
        lines += [f"- looked at, not used: {_name(u)} ({why})" for u, why in links["set_aside"]] + [""]
    if NOT_IN_CORPUS:
        lines += ["## Documents not in the corpus", "",
                  "Found on 2026-12-01 by a search of each bank's own site, not by the checks above. The app does not answer from them; "
                  "adding one is a decision for the author, after the document has been read.", ""]
        lines += [f"- **{title}**, `{url}`: {note}" for title, url, note in NOT_IN_CORPUS] + [""]
    lines += ["## What this cannot show", "",
              "- A document published at a new address on a page that is not in the table of listing pages.",
              "- Anything on RBI's pages: never fetched; check them by hand.",
              "- ICICI's files, unless a person downloaded copies by hand and gave the folder (`--icici DIR`).",
              "- Whether the second reader agrees on one-digit numbers: list and footnote numbers differ between readers, so only numbers of "
              "two or more digits are compared. The byte comparison covers every character.",
              "- Whether the second reader reads cleanly: its conversion varies from call to call (on 2026-12-01 one unchanged file came back "
              "once with letters missing at line ends), so a passage it misses is looked for in up to three readings in all.",
              "- Tomorrow. A match is true on the date above only. The bank may change a document on any day.",
              "- Whether a branch follows its own document. This is a comparison of documents, not advice.", "",
              f"Olostep credits used: {results['credits']}" + (f"; {results['cached']} scrape(s) came from Olostep's own cache, so those readings may be older than today." if results["cached"] else "."), ""]
    return "\n".join(lines)


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("repo")
    ap.add_argument("--icici")
    ap.add_argument("--out")
    ap.add_argument("--no-olostep", action="store_true")
    a = ap.parse_args(argv)
    repo, today = Path(a.repo), date.today().isoformat()
    data = json.loads((repo / "corpus/passages.json").read_text(encoding="utf-8"))
    key = None
    if not a.no_olostep:
        sys.path.insert(0, str(repo))
        from app.env import load_env  # the .env loader never prints a value
        env = {}
        load_env(str(repo / ".env"), env)
        key = env.get("OLOSTEP_API_KEY") or os.environ.get("OLOSTEP_API_KEY")
    icici = None
    if a.icici:
        icici = {p.name.lower(): p.read_bytes() for p in Path(a.icici).iterdir() if p.suffix.lower() == ".pdf"}
    results = run(data, fetch, make_scrape(key) if key else None, icici)
    out = Path(a.out) if a.out else repo / "docs" / f"DRIFT-{today}.md"
    out.write_text(render(results, today), encoding="utf-8")
    todo = needs_a_person(results)
    print(f"{len(results['sources'])} sources, {len(results['listings'])} listing pages, {results['credits']} Olostep credits; "
          f"{len(todo)} items for a person; report: {out}")
    return 1 if todo else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main(sys.argv[1:]))
