// What a host page does with the link: gives it a case, the engine's answer for that case, and a language.
// Here the cases and answers are the three stored samples the demo server offers.
const picker = document.getElementById('sample-case');
const language = document.getElementById('sheet-lang');
const link = document.querySelector('counter-sheet-link');
const samples = await (await fetch('/demo/fixtures.json')).json();

for (const name of Object.keys(samples)) picker.append(new Option(name, name));

function show() {
  const sample = samples[picker.value];
  link.case = sample.case;
  link.result = sample.result;
  link.lang = language.value;
}

picker.addEventListener('change', show);
language.addEventListener('change', show);
show();
