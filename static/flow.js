// The picture questions: the card's questions as a list of screens, one question each, worked out from the answers so far. Plain data, no page.
// The accounts come first (the bank is the easiest thing to answer), then the questions about the claim. A question that depends on an
// earlier answer is listed right after it, only while that answer calls for it, so the list is worked out again after every answer.
import {ACCOUNT_FIELDS, CASE_FIELDS, MAX_ACCOUNTS, addAccount, blankAccount, blankValues, cleanAmount, cleanValues, shown} from "./card.js";

// id is the card's own name for the answer (a JSON pointer); kind is "field" (a question of the card, in `field`), "balance" or "another".
// `account` is the account's place in the list, left out for a question about the claim.
export function screens(values) {
  const list = [];
  const ask = (fields, answers, prefix, account) => {
    for (const field of fields) if (shown(field, answers)) list.push({id: `${prefix}/${field.key}`, kind: "field", field, account});
  };
  values.accounts.forEach((a, i) => {
    ask(ACCOUNT_FIELDS, a, `/accounts/${i}`, i);
    list.push({id: `/accounts/${i}/balance`, kind: "balance", account: i});
    if (i < values.accounts.length - 1 || values.accounts.length < MAX_ACCOUNTS) list.push({id: `/accounts/${i}/another`, kind: "another", account: i});
  });
  ask(CASE_FIELDS, values, "", undefined);
  return list;
}

// The values with `value` given on `screen`; null is "not sure": what a new card has in that place. A field takes the string (or the list of ticks)
// the card's own control would hold, the amount takes {low, high} as typed, and "another" takes true or false: yes adds a blank account unless
// the next one is already there, no drops the accounts after this one (the person went back and changed their mind). `values` is left as it was.
export function answer(values, screen, value) {
  const i = screen.account;
  if (screen.kind === "another") {
    if (!value) return {...values, accounts: values.accounts.slice(0, i + 1)};
    return values.accounts.length > i + 1 ? values : addAccount(values);
  }
  const put = (place, blank) => screen.kind === "balance"
    ? {...place, low: value?.low ?? "", high: value?.high ?? ""}
    : {...place, [screen.field.key]: Array.isArray(value) ? [...value] : value ?? blank[screen.field.key]};
  if (i === undefined) return put(values, blankValues());
  return {...values, accounts: values.accounts.map((a, j) => (j === i ? put(a, blankAccount()) : a))};
}

// The questions as they were kept (static/keep.js), cleaned as the card cleans its values; null for what is not questions. The reader is put on their question, or on the last one if it is no longer asked;
// only a question that is asked keeps its mark as answered, and what was typed in the amount comes back only on the amount's own question.
export function revive(raw) {
  const values = cleanValues(raw?.values);
  if (!values) return null;
  const list = screens(values);
  const at = list.some((s) => s.id === raw.at) ? raw.at : list[list.length - 1].id;
  const answered = Object.fromEntries(list.filter((s) => raw.answered?.[s.id] === true).map((s) => [s.id, true]));
  const typed = at === raw.at && list.find((s) => s.id === at).kind === "balance" && raw.typed && typeof raw.typed === "object"
    ? {low: cleanAmount(raw.typed.low), high: cleanAmount(raw.typed.high)} : null;
  return {values, at, answered, typed};
}
