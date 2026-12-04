// The page's reading of a result, as plain data: no DOM, no fetch, so node can test it. A result goes in, a view comes out.
// render.js turns the view into elements and never decides anything the engine decided.
//
// Source numbers: every plan lists its sources once each, numbered 1, 2, 3 ... in the order they first appear on the page:
// the notes that can change the route (ROUTE_NOTES), then per branch the limit
// it depends on, its own sources, its conditions, its documents (grouped by need, then the alternative sets), its notes (the ones to check first, as
// the page lists them), and last the account's other notes. The code below allocates numbers in exactly that order; web_tests/view.test.mjs walks it.
//
// The bank's limit for the simplified procedure is not a card of its own: it is said inside the two legal-heir routes, the only
// ones that depend on it, as a sentence under the route's name, and only there: the engine's own longer statement of it is not said on the page (the author's
// choice of 3 Dec 2026), and a limit no route depends on is not said at all. The raw result still carries both per plan (the contract, the copilot and the
// counter sheet read it there); only this view leaves them out.

export const NEEDS = ["required", "if_applicable", "bank_may_ask"];

// Which notes say "check this with the bank", which are good to know, and the one that is the page's standing disclaimer.
export const NOTE_GROUPS = {
  check: ["threshold_boundary", "threshold_not_stated", "aggregation_unstated", "sources_differ", "not_stated",
    "claim_on_hold", "document_formality", "out_of_scope", "joint_term_deposit_consent"],
  know: ["nominee_trustee", "nominee_any_amount", "term_deposit_premature", "at_the_counter"],
  policy: ["bank_policy_governs"],
};
// The notes of an account that can change which route applies: the bank does not state its limit, the balance may sit on it, the limit may count the bank's
// accounts together. The page shows them next to the routes, ahead of them; the account's other notes come after the documents. A route's own notes are about
// that route, so they are never split.
export const ROUTE_NOTES = ["threshold_boundary", "threshold_not_stated", "aggregation_unstated"];
// The answers a route can wait on, as the engine names the fact (the last part of a condition's pointer), in the order the page names the first one that is
// still open: the ones the bank holds on record first (a nominee, a survivorship clause), then the family's own, the heavy ones last. The balance is left out on
// purpose: the sentence about the limit already says it is open, and its condition is also open when the amount is a range or sits on the limit, which is not
// "not sure". app/test_open_answer.py ties this list to the facts the engine's gates rest on. ASK_THE_BRANCH: the two the family can only learn from the bank.
export const OPEN_ORDER = ["survivorship", "nominee", "claimant_role", "will", "will_probated", "dispute", "restraining_order"];
export const ASK_THE_BRANCH = ["survivorship", "nominee"];
// A kind this page does not know yet is shown as something to check: a note is never dropped.
const groupOf = (kind) => Object.keys(NOTE_GROUPS).find((g) => NOTE_GROUPS[g].includes(kind)) ?? "check";
// The page lists a group's notes together, the ones to check first; notes are put in that order before they are numbered.
// (The sort is stable, so inside a group the engine's order stands.)
const inGroupOrder = (notes) => [...notes].sort((a, b) => Object.keys(NOTE_GROUPS).indexOf(groupOf(a.kind)) - Object.keys(NOTE_GROUPS).indexOf(groupOf(b.kind)));

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const fmtInr = (n) => "₹" + new Intl.NumberFormat("en-IN-u-nu-latn").format(n);

// An amount as a reader says it: whole crores in crore, whole lakhs in lakh, anything else in full (never a decimal: "₹12,50,000", not "₹12.5 lakh").
export function fmtLakh(inr, lang) {
  const unit = inr > 0 && inr % 1e7 === 0 ? [1e7, "crore", "करोड़"] : inr > 0 && inr % 1e5 === 0 ? [1e5, "lakh", "लाख"] : null;
  return unit ? `${fmtInr(inr / unit[0])} ${unit[lang === "hi" ? 2 : 1]}` : fmtInr(inr);
}

// The two routes that depend on the bank's limit, each on its own side of it, and the engine's condition that says whether the balance is known on that side.
const LIMIT_SIDE = {legal_heir_up_to_limit: "up", legal_heir_above_limit: "above"};
const BALANCE_KEY = {up: "balance_up_to_threshold", above: "balance_above_threshold"};
const dependsOnLimit = (b) => Object.hasOwn(LIMIT_SIDE, b.route);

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

// How many of the documents a route takes the reader has ready, as {done, total}; has(key) says whether a document is ticked. Only the documents the reader needs count (not the ones
// needed only in some situations, nor the ones the bank may also ask for), a line of "any one of these" counts once and is ready with any one of its documents, and the sets (one of which
// is added to the route's own documents) count as one more, ready when one of them has every document it needs ready: a route is not "all ready" while the documents it adds are not.
// A route that takes nothing the reader needs has a total of 0, and the page shows no count for it.
export function readiness(b, has) {
  const needed = (groups) => groups.filter((g) => g.need === "required").flatMap((g) => g.items);
  const ready = (line) => line.docs.some((d) => has(d.key));
  const own = needed(b.needs);
  const aSetIsWhole = b.packages.some((groups) => needed(groups).every(ready));
  return {done: own.filter(ready).length + (aSetIsWhole ? 1 : 0), total: own.length + (b.packages.length > 0 ? 1 : 0)};
}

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

// The fact a condition rests on, as the engine names it: the last part of its pointer ("/accounts/0/nominee" is "nominee"), or null when it names none.
const factOf = (c) => c.facts?.[0]?.split("/").pop() ?? null;

// The answer an account waits on: the first of OPEN_ORDER that a route still has open, and for each wording of it the routes it leads to, in the engine's
// order. Null when no such answer is open (the balance alone is not one). It reuses the conditions' own texts, so it adds no source and no number.
function openAnswer(branches) {
  const open = branches.flatMap((b) => b.conditions.filter((c) => c.status === "unknown").map((c) => ({c, route: b.route})));
  const fact = OPEN_ORDER.find((f) => open.some((o) => o.c.fact === f));
  if (!fact) return null;
  const ifs = [];
  for (const {c, route} of open.filter((o) => o.c.fact === fact)) {
    const same = ifs.find((i) => i.text.text === c.text.text);
    if (!same) ifs.push({text: c.text, routes: [route]});
    else if (!same.routes.includes(route)) same.routes.push(route);
  }
  return {fact, ask: ASK_THE_BRANCH.includes(fact), ifs};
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
    const t = plan.threshold;
    const note = (n) => ({kind: n.kind, group: groupOf(n.kind), text: text(n.text), refs: refs(n.citations)});
    const doc = (d) => ({key: d.key, label: text(docInfo[d.key]?.label ?? {en: d.name}), name: d.name, form: d.form, refs: refs(d.citations)});
    const item = (i) => ({docs: i.docs.map(doc), anyOne: i.docs.length > 1});
    const needs = (items) => groupByNeed(items).map((g) => ({need: g.need, items: g.items.map(item)}));
    // What a limit route says of the limit: its side, whether the balance is still open, whose figure it is and how it is said, and the sources the limit rests on.
    const limit = (b) => {
      if (!t || !dependsOnLimit(b)) return null;
      const side = LIMIT_SIDE[b.route];
      return {side, open: b.conditions.find((c) => c.key === BALANCE_KEY[side])?.status !== "met", basis: t.basis,
        amount: fmtLakh(t.inr, lang), refs: refs(t.citations)};
    };
    const branch = (b) => {
      const said = limit(b); // numbered before the route's own sources: it is said under the route's name, above them
      const own = refs(b.citations);
      const conditions = b.conditions.map((c) => ({key: c.key, fact: factOf(c), status: c.status, text: text(c.text), refs: refs(c.citations)}));
      const checklist = needs(b.checklist);
      const packages = b.alternatives.map(needs);
      return {route: b.route, limit: said, refs: own, conditions, needs: checklist, packages, notes: inGroupOrder(b.notes).map(note)};
    };
    // Numbered in the order the page shows them: the notes that can change the route, the routes, the other notes.
    const ordered = inGroupOrder(plan.notes);
    const deciding = ordered.filter((n) => ROUTE_NOTES.includes(n.kind)).map(note);
    const branches = plan.branches.map(branch);
    const notes = ordered.filter((n) => !ROUTE_NOTES.includes(n.kind)).map(note);
    return {id: plan.account_id, bank: plan.bank, kind: plan.kind, deciding, open: openAnswer(branches), branches, notes, sources};
  };

  const policy = result.notes.find((n) => n.kind === "bank_policy_governs");
  const {sources: noticeSources, refs: noticeRefs} = notebook();
  const notices = inGroupOrder(result.notes.filter((n) => n.kind !== "bank_policy_governs"))
    .map((n) => ({kind: n.kind, group: groupOf(n.kind), text: text(n.text), refs: noticeRefs(n.citations)}));
  const plans = result.plans.map(planView);
  return {retrieved: fmtDate(result.corpus_retrieved, lang), policy: policy ? text(policy.text) : null, notices, noticeSources, plans,
    fallbackCount: fallbacks};
}
