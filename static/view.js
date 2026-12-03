// The page's reading of a result, as plain data: no DOM, no fetch, so node can test it. A result goes in, a view comes out.
// render.js turns the view into elements and never decides anything the engine decided.
//
// Source numbers: every plan lists its sources once each, numbered 1, 2, 3 ... in the order they first appear on the page:
// threshold, plan notes, then per branch its own sources, its conditions, its documents (grouped by need, then the
// alternative sets), its notes (the ones to check first, as the page lists them). The code below allocates numbers in
// exactly that order; web_tests/view.test.mjs walks it.

export const NEEDS = ["required", "if_applicable", "bank_may_ask"];

// Which notes say "check this with the bank", which are good to know, and the one that is the page's standing disclaimer.
export const NOTE_GROUPS = {
  check: ["threshold_boundary", "threshold_not_stated", "aggregation_unstated", "sources_differ", "not_stated",
    "claim_on_hold", "document_formality", "out_of_scope", "joint_term_deposit_consent"],
  know: ["nominee_trustee", "nominee_any_amount", "term_deposit_premature"],
  policy: ["bank_policy_governs"],
};
// A kind this page does not know yet is shown as something to check: a note is never dropped.
const groupOf = (kind) => Object.keys(NOTE_GROUPS).find((g) => NOTE_GROUPS[g].includes(kind)) ?? "check";
// The page lists a group's notes together, the ones to check first; notes are put in that order before they are numbered.
// (The sort is stable, so inside a group the engine's order stands.)
const inGroupOrder = (notes) => [...notes].sort((a, b) => Object.keys(NOTE_GROUPS).indexOf(groupOf(a.kind)) - Object.keys(NOTE_GROUPS).indexOf(groupOf(b.kind)));

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const fmtInr = (n) => "₹" + new Intl.NumberFormat("en-IN-u-nu-latn").format(n);

// "2026-10-01", "2025-09" or "2025" as the reader writes it; anything else is shown as it came, never as "Invalid Date".
export function fmtDate(iso, lang) {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(iso);
  if (!m) return iso;
  const [year, month, day] = [+m[1], +(m[2] ?? 1), +(m[3] ?? 1)];
  const t = new Date(Date.UTC(year, month - 1, day));
  if (t.getUTCFullYear() !== year || t.getUTCMonth() !== month - 1 || t.getUTCDate() !== day) return iso;
  if (!m[2]) return String(year);
  if (lang === "hi") { // ICU names the months; -nu-latn keeps the digits plain
    return new Intl.DateTimeFormat("hi-IN-u-nu-latn", {timeZone: "UTC", year: "numeric", month: "long", day: m[3] ? "numeric" : undefined}).format(t);
  }
  return `${m[3] ? day + " " : ""}${MONTHS[month - 1]} ${year}`;
}

// A text in the language asked for; with no Hindi it is the English, marked, so the page can say Hindi is missing.
export const pick = (text, lang) => (lang === "hi" && text.hi
  ? {text: text.hi, lang: "hi", fallback: false}
  : {text: text.en, lang: "en", fallback: lang === "hi"});

// [{need, items}] in the fixed order, empty groups left out.
export const groupByNeed = (items) => NEEDS.map((need) => ({need, items: items.filter((i) => i.need === need)})).filter((g) => g.items.length);

// The page-watch line for one bank (app/watch.py makes the claim, GET /api/freshness carries it): the string to say and its dates, as {kind, key, vars}
// for t(), or null when the watch said nothing usable about the bank. Only a state and plain dates are read; a date fmtDate cannot turn into words is
// no date, so nothing else the server sends can reach the screen.
export function freshView(fresh, bank, lang) {
  const claim = fresh && typeof fresh === "object" && Object.hasOwn(fresh, bank) ? fresh[bank] : null;
  if (!claim || typeof claim !== "object") return null;
  const day = (iso) => {
    const said = typeof iso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? fmtDate(iso, lang) : iso;
    return said === iso ? null : said; // fmtDate gives back what it cannot read
  };
  const date = day(claim.date), since = day(claim.since);
  if (claim.state === "changed" && date) return {kind: "changed", key: "fresh.changed", vars: {date}};
  if (claim.state === "ok" && date && since) return {kind: "ok", key: "fresh.ok", vars: {date, since}};
  return null;
}

export function resultView(result, lang, docInfo) {
  let fallbacks = 0;
  const text = (t) => { const p = pick(t, lang); fallbacks += p.fallback; return p; };

  // One numbering of sources. A claim's numbers come back ascending; a number is new only when it is the next one.
  const notebook = () => {
    const sources = [], numbers = new Map();
    const refs = (citations) => [...new Set(citations.map((c) => {
      if (!numbers.has(c.passage_id)) {
        numbers.set(c.passage_id, sources.length + 1);
        sources.push({n: sources.length + 1, passage_id: c.passage_id, source: c.source, source_title: c.source_title, locator: c.locator,
          date: fmtDate(c.as_of ?? result.corpus_retrieved, lang), dated: c.as_of ? "as_of" : "retrieved"});
      }
      return numbers.get(c.passage_id);
    }))].sort((a, b) => a - b);
    return {sources, refs};
  };

  const planView = (plan) => {
    const {sources, refs} = notebook();
    const note = (n) => ({kind: n.kind, group: groupOf(n.kind), text: text(n.text), refs: refs(n.citations)});
    const doc = (d) => ({key: d.key, label: text(docInfo[d.key]?.label ?? {en: d.name}), name: d.name, form: d.form, refs: refs(d.citations)});
    const item = (i) => ({docs: i.docs.map(doc), anyOne: i.docs.length > 1});
    const needs = (items) => groupByNeed(items).map((g) => ({need: g.need, items: g.items.map(item)}));
    const branch = (b) => {
      const own = refs(b.citations);
      const conditions = b.conditions.map((c) => ({key: c.key, status: c.status, text: text(c.text), refs: refs(c.citations)}));
      const checklist = needs(b.checklist);
      const packages = b.alternatives.map(needs);
      return {route: b.route, refs: own, conditions, needs: checklist, packages, notes: inGroupOrder(b.notes).map(note)};
    };
    const t = plan.threshold;
    const threshold = t && {inr: t.inr, amount: fmtInr(t.inr), basis: t.basis, text: text(t.text), refs: refs(t.citations)};
    const notes = inGroupOrder(plan.notes).map(note);
    const branches = plan.branches.map(branch);
    return {id: plan.account_id, bank: plan.bank, kind: plan.kind, threshold, notes, branches, sources};
  };

  const policy = result.notes.find((n) => n.kind === "bank_policy_governs");
  const {sources: noticeSources, refs: noticeRefs} = notebook();
  const notices = inGroupOrder(result.notes.filter((n) => n.kind !== "bank_policy_governs"))
    .map((n) => ({kind: n.kind, group: groupOf(n.kind), text: text(n.text), refs: noticeRefs(n.citations)}));
  const plans = result.plans.map(planView);
  return {retrieved: fmtDate(result.corpus_retrieved, lang), policy: policy ? text(policy.text) : null, notices, noticeSources, plans,
    fallbackCount: fallbacks};
}
