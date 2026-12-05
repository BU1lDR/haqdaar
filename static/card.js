// The confirmation card as plain data: what it asks, how its answers become the draft the server reads, and how a draft read from
// the person's words fills it. No DOM, no fetch, so node can test it (web_tests/card.test.mjs).
//
// On the page a control's name and id are its JSON pointer ("/accounts/1/bank"), so the quotes the intake kept ("You wrote: ..."),
// the pointers the server answers `incomplete` with and the card's own errors all find their field without a lookup table.

export const MAX_ACCOUNTS = 12; // the contract's limit (case.schema.json: accounts.maxItems)
export const MAX_TEXT = 2000; // the longest text the server reads (intake/core.py MAX_TEXT); app/test_page_strings.py pins the two together

const TRI = ["yes", "no", "unknown"];

// A will or a dispute changes a plan only for an account in one name that has no nominee on record, or maybe has none: a joint account
// goes to the surviving holder and a nominee is paid whatever a will says. engine/test_skips.py runs the engine to prove it, and checks
// that these are the questions the page asks. Holders "unknown" counts as maybe one name: asking too much is the only mistake it can make.
const open = (a) => a.holders !== "joint" && a.nominee !== "yes";
const someOpen = (v) => v.accounts.some(open);

// control: radio, check or select. A radio ends with "unknown" so nobody is made to guess. `when`: asked only after that answer;
// `needs`: asked only while it says yes to the answers about the claim as a whole.
export const CASE_FIELDS = [
  {key: "claimant_role", control: "radio", options: ["nominee", "surviving_holder", "legal_heir", "unknown"]},
  {key: "will", control: "radio", options: TRI, needs: someOpen},
  {key: "will_probated", control: "radio", options: TRI, when: {will: "yes"}, needs: someOpen},
  {key: "dispute", control: "radio", options: TRI, needs: someOpen},
  {key: "restraining_order", control: "radio", options: TRI},
  {key: "out_of_scope", control: "check", options: ["current_account", "locker", "safe_custody", "loan", "other"]},
];
export const ACCOUNT_FIELDS = [
  {key: "bank", control: "select", options: ["sbi", "hdfc", "icici"]},
  {key: "kind", control: "select", options: ["savings", "term_deposit", "recurring_deposit"]},
  {key: "holders", control: "radio", options: ["single", "joint", "unknown"]},
  {key: "nominee", control: "radio", options: TRI},
  {key: "survivorship", control: "radio", options: TRI, when: {holders: "joint"}},
  {key: "other_holder_alive", control: "radio", options: TRI, when: {holders: "joint"}},
];

// --- a new card guesses nothing -------------------------------------------------------------------------------------------

const blank = (f) => (f.control === "check" ? [] : f.control === "select" ? "" : "unknown");
const fields = (list) => Object.fromEntries(list.map((f) => [f.key, blank(f)]));
export const blankAccount = () => ({...fields(ACCOUNT_FIELDS), low: "", high: ""});
export const blankValues = () => ({...fields(CASE_FIELDS), accounts: [blankAccount()]});

// --- amounts ----------------------------------------------------------------------------------------------------------------

// Whole rupees as typed: plain digits, or Indian (15,00,000) or western (1,500,000) grouping, in ASCII or Devanagari digits.
// Anything that could be read two ways ("1,5", "15,00") or is not a whole number of rupees is refused, never guessed: a wrong
// amount would put the claim on the wrong branch.
// ponytail: no "lakh" or "crore" words and no decimals; add them when people type them.
const PLAIN = /^\d+$/;
const GROUPED = /^(?:\d{1,2}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+)$/;
const TOP = 1e12; // the contract's limit (case.schema.json: Balance.low.maximum)

// {value: n}, {value: null} when blank (nothing given is not zero), or {error: "number" | "too_big"}.
export function parseRupees(text) {
  const t = text.trim().replace(/[०-९]/g, (d) => d.charCodeAt(0) - 0x966);
  if (t === "") return {value: null};
  if (!PLAIN.test(t) && !GROUPED.test(t)) return {error: "number"};
  const n = Number(t.replaceAll(",", "")); // 400 digits come out as Infinity, which is over the limit too
  return n > TOP ? {error: "too_big"} : {value: n};
}

// What the page says back under an amount as it is typed, so that a long run of digits is read as the person means it: the rupees in Indian grouping and, when the amount is a
// whole number of lakh (or of crore) to two decimals, the same in those words. Never rounded: anything else is the rupees alone. Nothing for a box the card cannot read.
// `say` gives the word for "amount.lakh" or "amount.crore" in the page's language.
const INDIAN = new Intl.NumberFormat("en-IN", {maximumFractionDigits: 2});
const split = (n) => (n >= 1e7 && n % 1e5 === 0 ? [1e7, "crore"] : n >= 1e5 && n % 1e3 === 0 ? [1e5, "lakh"] : [0]);
export function echoRupees(text, say) {
  const {value: n} = parseRupees(text);
  if (n == null) return "";
  const [per, unit] = split(n);
  return `₹${INDIAN.format(n)}` + (per ? ` = ${INDIAN.format(n / per)} ${say(`amount.${unit}`)}` : "");
}

// The limit each bank draws between the two ways to claim as a legal heir, in rupees (engine/data.py; engine/test_limits.py holds this table to it). The flow asks whether an account holds less than
// its bank's limit or more (static/flow-view.js), and each answer puts a figure a rupee short of the limit in the two boxes: a ceiling under it, or a floor over it. Exactly the limit is in neither
// answer, because the sources count it as a boundary none of them settles: an amount that is exactly the limit is for the boxes.
export const LIMITS = {sbi: 1500000, hdfc: 1500000, icici: 20000000};
export const sides = (limit) => ({less: {low: "", high: String(limit - 1)}, more: {low: String(limit + 1), high: ""}});
// A limit in the words a family uses: "₹15 lakh", "₹2 crore", or the rupees when it is not a whole number of either. `say` is as for echoRupees.
export function inWords(n, say) {
  const [per, unit] = split(n);
  return per ? `₹${INDIAN.format(n / per)} ${say(`amount.${unit}`)}` : `₹${INDIAN.format(n)}`;
}

// --- from the card to a draft -----------------------------------------------------------------------------------------------

export const shown = (f, answers) =>
  (!f.when || Object.entries(f.when).every(([key, want]) => answers[key] === want)) && (!f.needs || f.needs(answers));

// What goes to the server for one question: a ticked list as a copy; a question the card does not show, or one left blank, as
// "unknown"; a bank or kind not chosen as null, so the server can say what is missing.
const sent = (f, answers) => {
  if (f.control === "check") return [...answers[f.key]];
  return (shown(f, answers) && answers[f.key]) || (f.control === "select" ? null : "unknown");
};

// The draft for POST /api/case as {draft}, or {errors: [{pointer, slug}]} naming every amount that could not be used, and no draft.
// A blank floor is 0 and a blank ceiling is no ceiling; the ceiling is pointed at when it is below the floor.
export function buildDraft(values) {
  const errors = [];
  const accounts = values.accounts.map((a, i) => {
    const low = parseRupees(a.low), high = parseRupees(a.high);
    const at = (end) => `/accounts/${i}/balance/${end}`;
    if (low.error) errors.push({pointer: at("low"), slug: low.error});
    if (high.error) errors.push({pointer: at("high"), slug: high.error});
    if (low.value != null && high.value != null && high.value < low.value) errors.push({pointer: at("high"), slug: "order"});
    return {
      ...Object.fromEntries(ACCOUNT_FIELDS.map((f) => [f.key, sent(f, a)])),
      balance: {low: low.value ?? 0, high: high.value ?? null},
    };
  });
  if (errors.length) return {errors};
  return {draft: {...Object.fromEntries(CASE_FIELDS.map((f) => [f.key, sent(f, values)])), accounts}};
}

// --- from a draft to the card -----------------------------------------------------------------------------------------------

const fromDraft = (f, src) => (f.control === "check" ? [...(src[f.key] ?? [])] : src[f.key] ?? blank(f));

// A draft read from the person's words (or the example) as card values; a floor of 0 and a missing ceiling come back as empty
// boxes, as the person would leave them. The quotes (`evidence`) and `notices` stay with the caller.
export function draftToValues(draft) {
  const accounts = draft.accounts.map(({balance, ...a}) => ({
    ...Object.fromEntries(ACCOUNT_FIELDS.map((f) => [f.key, fromDraft(f, a)])),
    low: balance.low ? String(balance.low) : "",
    high: balance.high == null ? "" : String(balance.high),
  }));
  return {
    ...Object.fromEntries(CASE_FIELDS.map((f) => [f.key, fromDraft(f, draft)])),
    accounts: accounts.length ? accounts : [blankAccount()],
  };
}

// --- from the form on the page ----------------------------------------------------------------------------------------------

// What a browser sends for the card: one entry per radio group and select, one per ticked box, two amounts per account. A
// question left out reads as unanswered; the number of accounts is the highest one the form names.
export function valuesFromFormData(fd) {
  let count = 1;
  for (const name of fd.keys()) {
    const m = /^\/accounts\/(\d+)\//.exec(name);
    if (m) count = Math.max(count, +m[1] + 1);
  }
  const values = blankValues();
  for (const f of CASE_FIELDS) values[f.key] = f.control === "check" ? fd.getAll(`/${f.key}`) : fd.get(`/${f.key}`) ?? values[f.key];
  values.accounts = Array.from({length: count}, (_, i) => {
    const a = blankAccount();
    for (const f of ACCOUNT_FIELDS) a[f.key] = fd.get(`/accounts/${i}/${f.key}`) ?? a[f.key];
    a.low = fd.get(`/accounts/${i}/balance/low`) ?? "";
    a.high = fd.get(`/accounts/${i}/balance/high`) ?? "";
    return a;
  });
  return values;
}

// --- adding and removing accounts -----------------------------------------------------------------------------------------

export const addAccount = (values) =>
  values.accounts.length >= MAX_ACCOUNTS ? values : {...values, accounts: [...values.accounts, blankAccount()]};

// Account `at` goes, with the quotes the intake kept for it; the later accounts' quotes move down one place, so a "You wrote:" note
// never sits beside the wrong account. The card never holds none: the last one removed leaves one empty account.
export function dropAccount(values, evidence, at) {
  const accounts = values.accounts.filter((_, i) => i !== at);
  const kept = {};
  for (const [pointer, quote] of Object.entries(evidence)) {
    const m = /^\/accounts\/(\d+)(\/.*)$/.exec(pointer);
    if (!m) kept[pointer] = quote;
    else if (+m[1] !== at) kept[`/accounts/${+m[1] > at ? +m[1] - 1 : +m[1]}${m[2]}`] = quote;
  }
  return {values: {...values, accounts: accounts.length ? accounts : [blankAccount()]}, evidence: kept};
}

// --- what a tab keeps ---------------------------------------------------------------------------------------------------------

// The values as the card itself could hold them, from anything that was kept (static/keep.js): an answer that is not one of the question's options is "not sure", a list keeps only its own options, an
// amount keeps only digits and commas (twenty at most), and nothing the card has no place for stays. Gives null for what is not values at all. The argument is left as it was.
const AMOUNT = /^[0-9०-९,]{0,20}$/;
export const cleanAmount = (text) => (typeof text === "string" && AMOUNT.test(text.trim()) ? text.trim() : "");
const pick = (f, v) => (f.control === "check" ? f.options.filter((o) => Array.isArray(v) && v.includes(o)) : f.options.includes(v) ? v : blank(f));
const cleanFields = (list, src) => Object.fromEntries(list.map((f) => [f.key, pick(f, src?.[f.key])]));
export function cleanValues(raw) {
  if (!Array.isArray(raw?.accounts) || raw.accounts.length === 0) return null;
  const accounts = raw.accounts.slice(0, MAX_ACCOUNTS).map((a) => ({...cleanFields(ACCOUNT_FIELDS, a), low: cleanAmount(a?.low), high: cleanAmount(a?.high)}));
  return {...cleanFields(CASE_FIELDS, raw), accounts};
}

// --- the example ------------------------------------------------------------------------------------------------------------

// The two-bank case of contract/fixtures/two_banks_no_nominee, as the intake would read it from `text`. It fills the card with
// no model call, so it works without one; web_tests and app/ check it against the stored fixture and the live endpoints.
const sampleAccount = (bank) => ({
  bank, kind: "savings", holders: "single", survivorship: "unknown", other_holder_alive: "unknown", nominee: "no",
  balance: {low: 0, high: null},
});

export const SAMPLE = {
  text: "papa guzar gaye. SBI aur HDFC dono mein unka savings account hai, sirf unke naam par, koi nominee nahi hai. "
    + "Main unka beta hoon. Koi will nahi hai, koi jhagda ya court order nahi hai.",
  draft: {
    accounts: [sampleAccount("sbi"), sampleAccount("hdfc")],
    claimant_role: "legal_heir", will: "no", will_probated: "unknown", dispute: "no", restraining_order: "no", out_of_scope: [],
    evidence: {
      "/accounts/0/bank": "SBI", "/accounts/1/bank": "HDFC",
      "/accounts/0/kind": "savings account", "/accounts/1/kind": "savings account",
      "/accounts/0/holders": "sirf unke naam par", "/accounts/1/holders": "sirf unke naam par",
      "/accounts/0/nominee": "koi nominee nahi hai", "/accounts/1/nominee": "koi nominee nahi hai",
      "/claimant_role": "Main unka beta hoon", "/will": "Koi will nahi hai",
      "/dispute": "koi jhagda", "/restraining_order": "court order nahi hai",
    },
    notices: [],
  },
};
