"""Tests for drift.py. Offline: every network call is a fake. Run by pytest from the claim-navigator folder."""
import hashlib
import importlib.util
import json
import re
from pathlib import Path
from urllib.parse import urlsplit

import pymupdf
import pytest

spec = importlib.util.spec_from_file_location("drift", Path(__file__).resolve().with_name("drift.py"))
dr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(dr)


def pdf(*lines, title=""):
    doc = pymupdf.open()
    doc.set_metadata({"title": title})
    page = doc.new_page()
    for i, line in enumerate(lines):
        page.insert_text((72, 72 + 20 * i), line)
    return doc.tobytes()


def sha(data):
    return hashlib.sha256(data).hexdigest()


T1 = "Claims up to Rs 15,00,000 need no surety."
T2 = "The bank settles the claim within 15 calendar days."
BASE = pdf(T1, T2)


def passages(sid="t-bank"):
    return [{"id": "t.1", "source": sid, "locator": "para 1", "path": "x", "text": T1},
            {"id": "t.2", "source": sid, "locator": "para 2", "path": "x", "text": T2}]


# ---- the second reader -----------------------------------------------------------------------------------------------

MD = "## Claims\n\n1.  Claims up to **Rs 15,00,000** need no surety.\n2.  The bank settles the claim within 15 calendar days.\n"


def test_the_second_reader_finds_a_passage_through_markdown_decoration():
    assert dr.reader_of(MD)(T1 + " " + T2) == ("ok", [])


def test_the_second_reader_flags_a_changed_amount():
    verdict, missing = dr.reader_of(MD.replace("15,00,000", "20,00,000"))(T1)
    assert verdict == "numbers differ" and "15" in missing


def test_the_second_reader_flags_a_changed_word():
    assert dr.reader_of(MD.replace("surety", "security"))(T1) == ("not found", [])


def test_the_second_reader_flags_a_changed_period():
    verdict, missing = dr.reader_of(MD.replace("15 calendar", "30 calendar"))(T2)
    assert verdict == "numbers differ" and missing == ["15"]


def test_the_second_reader_does_not_mind_one_digit_list_numbers():
    assert dr.reader_of("Bring the death certificate and a KYC document.")("Bring (1) the death certificate and (2) a KYC document.") == ("ok", [])


# ---- the listing pages -----------------------------------------------------------------------------------------------

KNOWN = ["https://sbi.bank.in/documents/16012/22770835/18122025_Revised+Deceased+Claim+Forms"]
NEW = "https://sbi.bank.in/documents/1/2/19012026_New+Claim+Policy.pdf/abc?t=1"
LOCKER = "https://sbi.bank.in/documents/1/2/locker-annex-6.pdf"
LINKS = ["https://sbi.bank.in/web/personal-banking",
         "https://sbi.bank.in/documents/16012/22770835/18122025_Revised+Deceased+Claim+Forms.pdf/719e7408?t=176604",
         NEW, LOCKER]
PDF_SCOPE = re.compile(r"\.pdf(/|$)")


def test_a_listing_with_one_new_document_names_it():
    r = dr.link_changes(LINKS, KNOWN, PDF_SCOPE, {"locker-annex-6": "lockers, out of scope"})
    assert r["found"] == KNOWN and r["missing"] == [] and r["new"] == [NEW]
    assert r["set_aside"] == [(LOCKER, "lockers, out of scope")]


def test_a_known_document_that_is_no_longer_linked_is_missing():
    gone = "https://sbi.bank.in/documents/9/9/old-form"
    r = dr.link_changes(LINKS[:2], KNOWN + [gone], PDF_SCOPE, {})
    assert r["missing"] == [gone] and r["new"] == []


def test_links_outside_the_scope_are_not_counted():
    r = dr.link_changes(["https://sbi.bank.in/web/personal-banking", "https://sbi.bank.in/o/theme/logo.png"], KNOWN, PDF_SCOPE, {})
    assert r["new"] == [] and r["found"] == []


def test_the_query_and_the_case_of_a_link_do_not_matter():
    r = dr.link_changes(["HTTPS://SBI.BANK.IN/Documents/16012/22770835/18122025_Revised+Deceased+Claim+Forms.PDF?t=1"], KNOWN, PDF_SCOPE, {})
    assert r["found"] == KNOWN


# ---- the download check ----------------------------------------------------------------------------------------------

def test_the_same_bytes_are_unchanged():
    assert dr.compare_download("t-bank", sha(BASE), BASE, passages()) == {"status": "same"}


def test_new_bytes_with_a_changed_number_name_the_passage():
    new = pdf(T1.replace("15,00,000", "20,00,000"), T2)
    r = dr.compare_download("t-bank", sha(BASE), new, passages())
    assert r["status"] == "changed" and set(r["bad"]) == {"t.1"} and r["total"] == 2 and r["sha"] == sha(new)[:12]


def test_new_bytes_with_the_same_words_say_so():
    new = pdf(T1, T2, title="a new edition")  # a different file, the same words
    assert new != BASE
    r = dr.compare_download("t-bank", sha(BASE), new, passages())
    assert r["status"] == "changed" and r["bad"] == {} and r["total"] == 2


def test_a_pinned_visual_passage_is_listed_for_a_person_not_checked():
    ps = passages() + [{"id": "sbi.i-b.2", "source": "t-bank", "locator": "x", "path": "x", "text": "boxes"}]
    new = pdf(T1.replace("15,00,000", "20,00,000"), T2)
    r = dr.compare_download("t-bank", sha(BASE), new, ps)
    assert r["visual"] == ["sbi.i-b.2"] and r["total"] == 2 and set(r["bad"]) == {"t.1"}


# ---- the whole run ---------------------------------------------------------------------------------------------------

SBI = "https://sbi.bank.in/documents/1/2/forms"
HDFC = "https://www.hdfc.bank.in/x/annex-a.pdf"
ICICI = "https://www.icici.bank.in/y/annex-1.pdf"
RBI = "https://www.rbi.org.in/Scripts/page.aspx?id=1"
LIST_SBI = "https://sbi.bank.in/web/listing"


def data():
    src = {sid: {"url": url, "file": "corpus/raw/" + sid, "sha256": sha(BASE)} for sid, url in
           (("t-sbi", SBI), ("t-hdfc", HDFC), ("t-icici", ICICI), ("t-rbi", RBI))}
    return {"sources": src, "passages": [p for sid in src for p in ({**q, "id": sid + q["id"], "source": sid} for q in passages())]}


LISTINGS = [("SBI", LIST_SBI, PDF_SCOPE, ("t-sbi",), {})]


class Fakes:
    def __init__(self, bodies=None, md=MD):
        self.bodies, self.md, self.fetched, self.scraped = bodies or {}, md, [], []

    def get(self, url):
        self.fetched.append(url)
        body = self.bodies.get(url, BASE)
        if isinstance(body, Exception):
            raise body
        return body

    def scrape(self, url, links=False):
        self.scraped.append(url)
        md = self.md[min(self.scraped.count(url), len(self.md)) - 1] if isinstance(self.md, list) else self.md  # a list: one reading per call
        if isinstance(md, Exception):
            raise md
        return {"markdown": md, "links": [SBI + ".pdf/uuid?t=1"] if links else [], "credits": 1, "from_cache": False}


def by_sid(results):
    return {s["sid"]: s for s in results["sources"]}


def test_a_run_over_unchanged_sources_reports_them_unchanged():
    f = Fakes()
    res = dr.run(data(), f.get, f.scrape, listings=LISTINGS)
    s = by_sid(res)["t-sbi"]
    assert s["download"] == {"status": "same"}
    assert s["second"]["status"] == "ok" and s["second"]["ok"] == 2 and s["second"]["total"] == 2 and s["second"]["not_found"] == []
    found = res["listings"][0]["links"]  # the known URL is the source's own; the fake page links to it with a suffix and a query
    assert found["found"] == [SBI] and found["new"] == [] and found["missing"] == []
    assert res["credits"] == 3  # one source scrape for t-sbi, one for t-hdfc, one listing


BAD = MD.replace("surety", "security")  # a reading in which the second reader garbled one word


def test_a_clean_first_reading_is_not_repeated():
    f = Fakes()
    res = dr.run(data(), f.get, f.scrape, listings=LISTINGS)
    assert by_sid(res)["t-sbi"]["second"]["readings"] == 1 and f.scraped.count(SBI) == 1


def test_a_passage_the_second_reader_missed_is_looked_for_in_the_next_reading():
    f = Fakes(md=[BAD, MD])  # the converter varies from call to call
    res = dr.run(data(), f.get, f.scrape, listings=LISTINGS)
    s = by_sid(res)["t-sbi"]["second"]
    assert s["ok"] == 2 and s["not_found"] == [] and s["readings"] == 2 and f.scraped.count(SBI) == 2
    assert res["credits"] == 3 + 2  # one more reading each for t-sbi and t-hdfc


def test_a_passage_missed_in_every_reading_is_still_flagged_after_three_readings():
    f = Fakes(md=BAD)
    s = by_sid(dr.run(data(), f.get, f.scrape, listings=LISTINGS))["t-sbi"]["second"]
    assert s["not_found"] == ["t-sbit.1"] and s["ok"] == 1 and s["readings"] == 3 and f.scraped.count(SBI) == 3


def test_the_report_says_when_the_second_reader_needed_more_than_one_reading():
    f = Fakes(md=[BAD, MD])
    report = dr.render(dr.run(data(), f.get, f.scrape, listings=LISTINGS), "2026-12-01")
    assert "2 of 2 found, same numbers (after 2 readings" in report
    f = Fakes()
    assert "readings" not in dr.render(dr.run(data(), f.get, f.scrape, listings=LISTINGS), "2026-12-01").split("## Listing pages")[0]


def test_a_known_reader_difference_does_not_cause_more_readings(monkeypatch):
    monkeypatch.setattr(dr, "READER_ARTEFACTS", {"t-sbit.1": "spacing", "t-hdfct.1": "footer"})
    f = Fakes(md=BAD)
    assert by_sid(dr.run(data(), f.get, f.scrape, listings=LISTINGS))["t-sbi"]["second"]["readings"] == 1


def test_a_second_reading_that_fails_keeps_what_the_first_one_found():
    f = Fakes(md=[BAD, OSError("down")])
    s = by_sid(dr.run(data(), f.get, f.scrape, listings=LISTINGS))["t-sbi"]["second"]
    assert s["status"] == "ok" and s["not_found"] == ["t-sbit.1"] and s["readings"] == 1


def test_rbi_and_icici_are_never_fetched_and_never_sent_to_the_second_reader():
    f = Fakes()
    res = dr.run(data(), f.get, f.scrape, listings=LISTINGS)
    assert RBI not in f.fetched + f.scraped and ICICI not in f.fetched + f.scraped
    for sid in ("t-rbi", "t-icici"):
        assert by_sid(res)[sid]["download"]["status"] == "not fetched" and by_sid(res)[sid]["second"] is None


def test_icici_copies_supplied_by_hand_are_compared():
    f = Fakes()
    new = pdf(T1.replace("15,00,000", "20,00,000"), T2)
    res = dr.run(data(), f.get, f.scrape, icici_files={"annex-1.pdf": new}, listings=LISTINGS)
    d = by_sid(res)["t-icici"]["download"]
    assert d["status"] == "changed" and list(d["bad"]) == ["t-icici" + "t.1"]
    assert ICICI not in f.fetched + f.scraped


def test_a_failed_download_is_reported_and_the_run_goes_on():
    f = Fakes(bodies={SBI: TimeoutError("slow")})
    res = dr.run(data(), f.get, f.scrape, listings=LISTINGS)
    assert by_sid(res)["t-sbi"]["download"] == {"status": "error", "why": "TimeoutError"}
    assert by_sid(res)["t-hdfc"]["download"] == {"status": "same"}


def test_a_failed_second_reader_is_reported_and_the_run_goes_on():
    f = Fakes(md=OSError("down"))
    res = dr.run(data(), f.get, f.scrape, listings=LISTINGS)
    assert by_sid(res)["t-sbi"]["second"] == {"status": "error", "why": "OSError"}
    assert by_sid(res)["t-sbi"]["download"] == {"status": "same"}
    assert res["listings"][0]["links"] is None and res["listings"][0]["why"] == "OSError"


def test_no_second_reader_without_a_key():
    f = Fakes()
    res = dr.run(data(), f.get, None, listings=LISTINGS)
    assert by_sid(res)["t-sbi"]["second"] == {"status": "skipped", "why": "no Olostep key"}
    assert res["listings"][0]["links"] is None and res["listings"][0]["why"] == "no Olostep key" and f.scraped == []


def test_a_changed_source_and_an_unexplained_reader_miss_are_both_flagged_in_the_report():
    f = Fakes(bodies={SBI: pdf(T1.replace("15,00,000", "20,00,000"), T2)}, md=MD.replace("surety", "security"))
    report = dr.render(dr.run(data(), f.get, f.scrape, listings=LISTINGS), "2026-12-01")
    assert "CHANGED" in report and "t-sbit.1" in report
    assert "not found (unexplained)" in report.lower()


# ---- the report ------------------------------------------------------------------------------------------------------

def test_the_report_names_every_source_and_says_what_it_cannot_show():
    f = Fakes()
    res = dr.run(data(), f.get, f.scrape, listings=LISTINGS)
    report = dr.render(res, "2026-12-01")
    for sid in ("t-sbi", "t-hdfc", "t-icici", "t-rbi"):
        assert sid in report
    assert report.startswith("# Source drift check, 2026-12-01")
    assert "unchanged" in report and "not fetched" in report
    assert "cannot show" in report.lower()
    assert "up to three readings" in report


def test_the_report_makes_no_address_clickable():
    # GitHub links a plain address; linking to the banks' and RBI's sites is not cleared, so every address sits in a code span
    f = Fakes()
    report = dr.render(dr.run(data(), f.get, f.scrape, listings=LISTINGS), "2026-12-01")
    assert re.search(r"https?://|www\.", report)
    assert not re.search(r"https?://|www\.", re.sub(r"`[^`\n]*`", "", report))


# ---- the two network helpers -----------------------------------------------------------------------------------------

def test_retry_gives_the_second_try_one_chance():
    calls = []

    def flaky():
        calls.append(1)
        if len(calls) == 1:
            raise TimeoutError
        return "ok"

    assert dr.retry(flaky, wait=0) == "ok" and len(calls) == 2


def test_retry_gives_up_after_two_tries():
    calls = []

    def dead():
        calls.append(1)
        raise TimeoutError

    with pytest.raises(TimeoutError):
        dr.retry(dead, wait=0)
    assert len(calls) == 2


class Resp:
    def __init__(self, body):
        self.body = body

    def read(self, n=None):
        return self.body if n is None else self.body[:n]

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def test_fetch_sends_a_generic_client_name_and_caps_the_size(monkeypatch):
    seen = []
    monkeypatch.setattr(dr.urllib.request, "urlopen", lambda req, timeout=None: seen.append(req) or Resp(b"%PDF-1.4 x"))
    assert dr.fetch("https://sbi.bank.in/a") == b"%PDF-1.4 x"
    assert seen[0].get_header("User-agent") == "Mozilla/5.0 (compatible; page-reader/1.0)"
    monkeypatch.setattr(dr, "MAX_BYTES", 4)
    with pytest.raises(ValueError):
        dr.fetch("https://sbi.bank.in/a")


def test_scrape_sends_the_key_only_in_the_header_and_asks_for_links_when_told(monkeypatch):
    seen = []
    reply = {"credits_consumed": 1, "from_cache": False, "result": {"markdown_content": "# x", "links_on_page": ["https://a/b"]}}
    monkeypatch.setattr(dr.urllib.request, "urlopen", lambda req, timeout=None: seen.append(req) or Resp(json.dumps(reply).encode()))
    out = dr.make_scrape("KEY123")("https://sbi.bank.in/a", links=True)
    req = seen[0]
    assert req.get_header("Authorization") == "Bearer KEY123" and b"KEY123" not in req.data
    assert json.loads(req.data) == {"url_to_scrape": "https://sbi.bank.in/a", "formats": ["markdown"], "links_on_page": {}}
    assert out == {"markdown": "# x", "links": ["https://a/b"], "credits": 1, "from_cache": False}


# ---- what needs a person ---------------------------------------------------------------------------------------------

def test_nothing_needs_a_person_when_nothing_drifted():
    f = Fakes()
    res = dr.run(data(), f.get, f.scrape, listings=LISTINGS)
    assert dr.needs_a_person(res) == []  # ICICI and RBI are not fetched: a gap in the report, not an item for a person


def test_a_changed_file_a_failed_download_and_an_unexplained_miss_each_need_a_person():
    f = Fakes(bodies={SBI: pdf(T1.replace("15,00,000", "20,00,000"), T2), HDFC: OSError("x")}, md=MD.replace("surety", "security"))
    todo = "\n".join(dr.needs_a_person(dr.run(data(), f.get, f.scrape, listings=LISTINGS)))
    assert "t-sbi: the file changed (1 of 2" in todo
    assert "t-hdfc: the download failed (OSError)" in todo
    assert "t-sbi: the second reader disagrees" in todo


def test_a_known_reader_difference_does_not_need_a_person(monkeypatch):
    monkeypatch.setattr(dr, "READER_ARTEFACTS", {"t-sbit.1": "spacing", "t-hdfct.1": "footer"})
    f = Fakes(md=MD.replace("surety", "security"))
    assert dr.needs_a_person(dr.run(data(), f.get, f.scrape, listings=LISTINGS)) == []


def test_a_new_link_on_a_listing_page_needs_a_person():
    f = Fakes()
    f.scrape_orig = f.scrape
    f.scrape = lambda url, links=False: {**f.scrape_orig(url, links), "links": [SBI + ".pdf/uuid", NEW] if links else []}
    todo = dr.needs_a_person(dr.run(data(), f.get, f.scrape, listings=LISTINGS))
    assert todo == ["SBI: new on the listing page: 19012026_New Claim Policy.pdf"]


def test_a_known_document_that_vanished_from_a_listing_page_needs_a_person():
    f = Fakes()
    f.scrape_orig = f.scrape
    f.scrape = lambda url, links=False: {**f.scrape_orig(url, links), "links": []}
    assert dr.needs_a_person(dr.run(data(), f.get, f.scrape, listings=LISTINGS)) == ["SBI: no longer on the listing page: forms"]


def test_a_document_is_named_by_its_file_not_by_its_address():
    assert dr._name("https://sbi.bank.in/documents/1/2/18122025_Revised+Claim+Forms.pdf/719e-ab?t=1") == "18122025_Revised Claim Forms.pdf"
    assert dr._name("https://www.hdfc.bank.in/x/Form%20T1%20for%20Deletion.pdf") == "Form T1 for Deletion.pdf"
    assert dr._name("https://sbi.bank.in/documents/1/2/forms") == "forms"


def test_every_bank_source_in_the_corpus_is_on_a_listing_page_and_every_listing_names_real_sources():
    corpus = json.loads((Path(__file__).resolve().parents[1] / "passages.json").read_text(encoding="utf-8"))
    watched = {sid for _, _, _, sids, _ in dr.LISTINGS for sid in sids}
    banks = {sid for sid, s in corpus["sources"].items() if urlsplit(s["url"]).netloc != "www.rbi.org.in"}
    assert watched <= set(corpus["sources"]) and banks - watched == set()


def test_a_listing_that_cannot_be_read_needs_a_person_but_a_missing_key_is_only_a_gap():
    f = Fakes(md=OSError("down"))
    assert any(t.startswith("SBI: the listing page could not be read (OSError)") for t in dr.needs_a_person(dr.run(data(), f.get, f.scrape, listings=LISTINGS)))
    assert dr.needs_a_person(dr.run(data(), Fakes().get, None, listings=LISTINGS)) == []


def test_the_report_lists_documents_found_by_hand_only_when_there_are_some(monkeypatch):
    res = dr.run(data(), Fakes().get, Fakes().scrape, listings=LISTINGS)
    monkeypatch.setattr(dr, "NOT_IN_CORPUS", [])
    assert "Documents not in the corpus" not in dr.render(res, "2026-12-01")
    monkeypatch.setattr(dr, "NOT_IN_CORPUS", [("A policy", "https://sbi.bank.in/p.pdf", "read it first")])
    report = dr.render(res, "2026-12-01")
    assert "Documents not in the corpus" in report and "A policy" in report and "read it first" in report


def test_the_verdict_names_the_sources_that_were_not_compared():
    res = dr.run(data(), Fakes().get, Fakes().scrape, listings=LISTINGS)
    verdict = dr.render(res, "2026-12-01").split("## Sources")[0]
    assert "Nothing the checks could see needs a person." in verdict
    assert "`t-icici`" in verdict and "`t-rbi`" in verdict and "`t-sbi`" not in verdict


def test_the_report_names_new_and_set_aside_documents_by_file_name():
    f = Fakes()
    f.scrape_orig = f.scrape
    f.scrape = lambda url, links=False: {**f.scrape_orig(url, links), "links": [SBI + ".pdf/uuid", NEW, LOCKER] if links else []}
    listings = [("SBI", LIST_SBI, PDF_SCOPE, ("t-sbi",), {"locker-annex-6": "lockers, out of scope"})]
    report = dr.render(dr.run(data(), f.get, f.scrape, listings=listings), "2026-12-01")
    assert "**19012026_New Claim Policy.pdf**" in report
    assert "looked at, not used: locker-annex-6.pdf (lockers, out of scope)" in report
    assert LIST_SBI in report


def test_the_report_says_when_olostep_served_from_its_cache():
    res = dr.run(data(), Fakes().get, Fakes().scrape, listings=LISTINGS)
    res["cached"] = 2
    assert "2 scrape(s) came from Olostep's own cache" in dr.render(res, "2026-12-01")


def test_the_list_of_documents_found_by_search_has_the_hdfc_process_note_and_the_sbi_faq_page():
    urls = [url for _, url, _ in dr.NOT_IN_CORPUS]
    assert any(urlsplit(u).netloc == "www.hdfc.bank.in" and u.endswith("/Deceased_Claim_Process_CASA_and_Deposits.pdf") for u in urls)
    assert "https://sbi.bank.in/web/faq-s/faq-deceased-accounts" in urls


def test_the_newest_committed_report_carries_every_document_on_that_list():
    report = sorted((Path(__file__).resolve().parents[2] / "docs").glob("DRIFT-*.md"))[-1].read_text(encoding="utf-8")
    for title, url, note in dr.NOT_IN_CORPUS:
        assert urlsplit(url).netloc in ("sbi.bank.in", "www.hdfc.bank.in", "www.icici.bank.in"), title
        assert f"- **{title}**, `{url}`: {note}" in report, title


def test_the_readme_and_readiness_count_the_documents_on_that_list():
    root = Path(__file__).resolve().parents[2]
    word = {1: "one", 2: "two", 3: "three", 4: "four", 5: "five", 6: "six"}[len(dr.NOT_IN_CORPUS)]
    for name in ("README.md", "docs/READINESS.md"):
        assert f"lists {word} documents" in (root / name).read_text(encoding="utf-8"), name
