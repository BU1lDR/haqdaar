// The gathering list with a stand-in for the result page. The stand-in encodes no rules: it holds the three stored sample
// cases with their results and gives the list the result of the one picked. The real page gives it the result of POST /api/route.
const samples = await (await fetch('/demo/fixtures.json')).json();

const list = document.querySelector('gather-list');
const picker = document.querySelector('#sample-case');
const language = document.querySelector('#list-lang');
const plan = document.querySelector('#plan');

for (const name of Object.keys(samples)) picker.append(new Option(name, name));

// The plan the page shows: each account and its routes, from the result the list was given.
function show() {
  const { result } = samples[picker.value];
  plan.textContent = result.plans.map((p) => `${p.account_id}: ${p.branches.map((b) => b.route).join(', ')}`).join('; ');
  list.result = result;
}

picker.addEventListener('change', show);
// The list redraws itself in the new language and stays open if it was open.
language.addEventListener('change', () => { list.lang = language.value; });
list.lang = language.value;
show();
