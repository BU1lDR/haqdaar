// The what-if panel with a stand-in for the case page. The stand-in encodes no rules: it holds the three stored sample
// cases with their results and answers every changed case from them. The real page routes with POST /api/route instead.
const samples = await (await fetch('/demo/fixtures.json')).json();
const names = Object.keys(samples);

const panel = document.querySelector('what-if-panel');
const picker = document.querySelector('#sample-case');
const answerWith = document.querySelector('#answer-with');
const cannotRoute = document.querySelector('#cannot-route');
const language = document.querySelector('#panel-lang');
const plan = document.querySelector('#plan');

for (const name of names) {
  picker.append(new Option(name, name));
  answerWith.append(new Option(name, name));
}
answerWith.value = names[1] ?? names[0];

// The same case whatever order its keys come in.
const sorted = (value) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])]))
    : Array.isArray(value)
      ? value.map(sorted)
      : value;
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

// The plan the page shows: each account and its routes, from the result the panel was given last.
const showPlan = (result) => {
  plan.textContent = result.plans.map((p) => `${p.account_id}: ${p.branches.map((b) => b.route).join(', ')}`).join('; ');
};

const give = (c, r) => {
  panel.case = c;
  panel.result = r;
  showPlan(r);
};

function show() {
  const sample = samples[picker.value];
  give(sample.case, sample.result);
}

// The panel asks about a changed case: its own starting answers get the picked sample's own result back; any other case
// gets the result chosen above, or the answer that the rules do not cover it.
panel.addEventListener('case-change', (event) => {
  const asked = event.detail.case;
  const sample = samples[picker.value];
  if (same(asked, sample.case)) give(asked, sample.result);
  else if (cannotRoute.checked) panel.noRoute(asked);
  else give(asked, samples[answerWith.value].result);
});

picker.addEventListener('change', show);
// The panel redraws itself in the new language and keeps the answers it is showing.
language.addEventListener('change', () => { panel.lang = language.value; });
panel.lang = language.value;
show();
