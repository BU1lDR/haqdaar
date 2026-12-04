"""Render a CaseResult as one printable HTML document: one sheet per account, to hand over at the bank counter.

Every string a person reads goes through html.escape, so the only markup in the output is the fixed structure below."""
from html import escape

from contract.citations import passage_text
from contract.docinfo import DOC_INFO
from extras import stamps
from extras.counter_sheet import strings

LANGS = ("en", "hi")
STYLE_URL = "/api/sheet/style.css"


class _Page:
    def __init__(self, result, lang, checks=None):
        self.result, self.lang, self.ui = result, lang, strings.UI[lang]
        self.checks = checks  # what the daily read of the sources says (Checks.status()); extras/stamps.py reads it as data, so anything unusable adds nothing
        self.en_attr = "" if lang == "en" else ' lang="en"'  # English-only words on a Hindi page are marked as English
        # The clauses one sheet points at: passage_id -> (number, Citation). A clause is numbered where the sheet first
        # cites it, so every part below is built in the order it is printed.
        self.cited = {}

    def en(self, s):
        """English-only words (a bank's name): marked as English when the page is Hindi."""
        s = escape(s)
        return s if self.lang == "en" else f'<span lang="en">{s}</span>'

    def text(self, t):
        """A contract Text in this page's language. No Hindi on file: the English, marked, and a note that it is English."""
        if self.lang == "en":
            return escape(t.en)
        if t.hi:
            return escape(t.hi)
        return f'{self.en(t.en)} <span class="no-hi">{escape(self.ui["no_hi"])}</span>'

    def cites(self, citations):
        """Small numbers beside a statement, each leading to a clause printed at the foot of the sheet."""
        nums = sorted({self.cited.setdefault(c.passage_id, (len(self.cited) + 1, c))[0] for c in citations})
        if not nums:
            return ""
        word = escape(self.ui["cites_word"])
        return f' <span class="cites">[<span class="sr-only">{word} </span>{", ".join(map(str, nums))}]</span>'

    def based_on(self, citations):
        marks = self.cites(citations)
        return f'<p class="based-on">{escape(self.ui["based_on"])}{marks}</p>\n' if marks else ""

    def checked(self, c):
        """The day the file this clause is from was last checked, in the words the page uses for it (a printed sheet has no script), or nothing when the daily read says nothing of it."""
        stamp = stamps.stamp_for(self.checks, c.source, c.passage_id)
        if stamp is None:
            return ""
        key, day = stamp
        return f'<p class="cite-checked" data-state="{key.split(".")[1]}">{escape(stamps.say(key, self.lang, day))}</p>\n'

    def clause(self, number, c):
        """One cited clause: where it comes from, as of when, the document's own words (never reworded) and, when the daily read has one, the day its file was last checked."""
        date = c.as_of or self.result.corpus_retrieved
        when = escape(self.ui["asof" if c.as_of else "undated"].format(date=date))
        en = self.en_attr
        return (
            f'<li class="clause" data-passage="{escape(c.passage_id)}">\n'
            f'<p class="cite-head"><span class="cite-no">[{number}]</span> '
            f'<span class="cite-source"{en}>{escape(c.source_title)}</span>, '
            f'<span class="cite-locator"{en}>{escape(c.locator)}</span> '
            f'(<span class="cite-asof">{when}</span>)</p>\n'
            f'<blockquote class="cite-text"{en}>{escape(passage_text(c.passage_id))}</blockquote>\n{self.checked(c)}</li>\n'
        )

    def clauses(self):
        """The clauses this sheet pointed at, in number order. A sheet that cites nothing prints no list."""
        if not self.cited:
            return ""
        items = "".join(self.clause(n, c) for n, c in self.cited.values())
        return (
            f'<section class="clauses">\n<h3>{escape(self.ui["clauses"])}</h3>\n'
            f'<ol class="clause-list">\n{items}</ol>\n</section>\n'
        )

    def condition(self, c):
        label = escape(strings.STATUS[c.status][self.lang])
        marks = self.cites(c.citations)
        return f'<li class="condition {c.status}"><span class="status">{label}</span> {self.text(c.text)}{marks}</li>\n'

    def doc(self, d):
        """The bank's own name for a document, as its source words it. The Hindi sheet puts a Hindi label before it."""
        en = self.en_attr
        label = f'<span class="doc-label">{self.text(DOC_INFO[d.key].label)}</span> ' if self.lang == "hi" else ""
        form = f' <span class="doc-form"{en}>({escape(d.form)})</span>' if d.form else ""
        return f'{label}<span class="doc-name"{en}>{escape(d.name)}</span>{form}{self.cites(d.citations)}'

    def item(self, it):
        need = escape(strings.NEED[it.need][self.lang])
        head = (
            f'<li class="item {it.need}"><span class="box" aria-hidden="true"></span> '
            f'<span class="need">{need}</span> '
        )
        if len(it.docs) == 1:
            return f'{head}<span class="doc">{self.doc(it.docs[0])}</span></li>\n'
        docs = "".join(f'<li class="doc">{self.doc(d)}</li>\n' for d in it.docs)
        any_one = escape(self.ui["any_one"])
        return f'{head}<span class="any-one">{any_one}</span>\n<ul class="any-list">\n{docs}</ul></li>\n'

    def checklist(self, items):
        return '<ul class="checklist">\n' + "".join(self.item(i) for i in items) + "</ul>\n"

    def packages(self, alternatives):
        """Alternatives are packages of which exactly one is needed, on top of the checklist (contract README)."""
        if not alternatives:
            return ""
        option = escape(self.ui["option"])
        listed = "".join(
            f'<li class="package"><p class="package-name">{option} {k}</p>\n{self.checklist(items)}</li>\n'
            for k, items in enumerate(alternatives, 1)
        )
        return (
            f'<section class="packages">\n<h4>{escape(self.ui["packages"])}</h4>\n'
            f'<ul class="package-list">\n{listed}</ul>\n</section>\n'
        )

    def threshold(self, t):
        """The limit in the engine's own words, with whose figure it is. The number itself (t.inr) is never printed."""
        if t is None:
            return ""
        basis = escape(strings.BASIS[t.basis][self.lang])
        return (
            f'<p class="threshold"><span class="basis {t.basis}">{basis}</span> '
            f"{self.text(t.text)}{self.cites(t.citations)}</p>\n"
        )

    def notes(self, notes, cls, level, heading):
        """A titled list of notes in the engine's words, or nothing at all when there are none."""
        if not notes:
            return ""
        items = "".join(
            f'<li class="note {escape(n.kind)}">{self.text(n.text)}{self.cites(n.citations)}</li>\n' for n in notes
        )
        return (
            f'<section class="{cls}">\n<h{level}>{escape(heading)}</h{level}>\n'
            f'<ul class="notes">\n{items}</ul>\n</section>\n'
        )

    def branch(self, n, m, b):
        """Page one's part of a branch: its title and the papers to bring."""
        hid = f"branch-{n}-{m}"
        title = escape(strings.ROUTE_TITLES[b.route][self.lang])
        docs = f'<section class="docs">\n<h4>{escape(self.ui["docs"])}</h4>\n{self.checklist(b.checklist)}</section>\n'
        packages = self.packages(b.alternatives)
        return f'<article class="branch" aria-labelledby="{hid}">\n<h3 id="{hid}">{title}</h3>\n{docs}{packages}</article>\n'

    def branch_more(self, b):
        """The branch's part after page one: what it is based on, why it applies, what to know. Its title is repeated so the
        part can be read alone; a branch with none of these has no such part."""
        based_on = self.based_on(b.citations)
        path = ""
        if b.conditions:
            path = (
                f'<section class="path">\n<h4>{escape(self.ui["path"])}</h4>\n<ul class="conditions">\n'
                + "".join(self.condition(c) for c in b.conditions)
                + "</ul>\n</section>\n"
            )
        notes = self.notes(b.notes, "branch-notes", 4, self.ui["branch_notes"])
        if not (based_on or path or notes):
            return ""
        title = escape(strings.ROUTE_TITLES[b.route][self.lang])
        return f'<article class="branch-more">\n<h3>{title}</h3>\n{based_on}{path}{notes}</article>\n'

    def draft_notice(self):
        """Until someone who reads Hindi has checked this page's Hindi, every Hindi sheet says so, once, at the top."""
        if self.lang == "en":
            return ""
        english = escape(strings.UI["en"]["draft"])
        return f'<p class="draft-notice">{escape(self.ui["draft"])} <span lang="en">{english}</span></p>\n'

    def sheet(self, n, plan):
        self.cited = {}
        title = f"{self.en(strings.BANKS[plan.bank])} · {escape(strings.KINDS[plan.kind][self.lang])}"
        draft = self.draft_notice()
        limit = self.threshold(plan.threshold)
        # Page one is what a family takes to the counter. The account's own notes stay on it (a claim on hold, no route
        # found, how the limit was compared): they decide whether and which route applies.
        plan_notes = self.notes(plan.notes, "plan-notes", 3, self.ui["plan_notes"])
        branches = "".join(self.branch(n, m, b) for m, b in enumerate(plan.branches, 1))
        # After it, on a page of their own: why each branch applies, the notes for the whole claim (on every sheet) and the
        # clauses. They are built in print order, because a clause is numbered where it is first cited. The policy notice
        # is the footer's, not a note of its own.
        more = "".join(self.branch_more(b) for b in plan.branches)
        case = [x for x in self.result.notes if x.kind != "bank_policy_governs"]
        case_notes = self.notes(case, "case-notes", 3, self.ui["case_notes"])
        details = f"{more}{case_notes}{self.clauses()}"
        after = f'<section class="details">\n{details}</section>\n' if details else ""
        return (
            f'<section class="sheet" aria-labelledby="sheet-{n}">\n'
            f'<h2 id="sheet-{n}">{title} <span class="acct-id">({escape(plan.account_id)})</span></h2>\n'
            f"{draft}{limit}{plan_notes}{branches}"
            # The notice says the guidance is drawn from the documents retrieved on the date shown: the date is on this page too.
            f'<footer class="notice-policy">{self.retrieved()}<p>{self.policy_notice()}</p></footer>\n'
            f"{after}</section>\n"
        )

    def retrieved(self):
        return f"<p>{escape(self.ui['retrieved'])}: {escape(self.result.corpus_retrieved)}</p>\n"

    def policy_notice(self):
        """The engine's own note when it sent one, otherwise the fixed text: a sheet never goes out without it."""
        note = next((n for n in self.result.notes if n.kind == "bank_policy_governs"), None)
        return escape(self.ui["policy_fallback"]) if note is None else self.text(note.text)

    def document(self):
        sheets = "".join(self.sheet(n, plan) for n, plan in enumerate(self.result.plans, 1))
        return (
            "<!doctype html>\n"
            f'<html lang="{self.lang}">\n<head>\n<meta charset="utf-8">\n'
            '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
            '<meta name="robots" content="noindex">\n'
            f"<title>{escape(self.ui['title'])}</title>\n"
            f'<link rel="stylesheet" href="{STYLE_URL}">\n</head>\n<body>\n'
            f'<header class="doc-head">\n<h1>{escape(self.ui["title"])}</h1>\n'
            f"{self.retrieved()}</header>\n"
            f"<main>\n{sheets}</main>\n</body>\n</html>\n"
        )


def render_sheet(result, lang, checks=None):
    """`checks` is the daily read's status (what GET /api/checks sends) or None: with it each clause also says the day its file was last checked."""
    if lang not in LANGS:
        raise ValueError(f"lang must be one of {LANGS}")
    return _Page(result, lang, checks).document()
