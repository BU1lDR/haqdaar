// Demo page only: offers the stored sample cases to the panel. The real page gives the panel the case the visitor has built.
const samples = await (await fetch('/demo/fixtures.json')).json();
const picker = document.getElementById('sample-case');
const language = document.getElementById('panel-lang');
const panel = document.querySelector('case-copilot');

for (const name of Object.keys(samples)) picker.append(new Option(name, name));
panel.lang = language.value;

const show = () => {
  panel.case = samples[picker.value].case;
};
picker.addEventListener('change', show);
language.addEventListener('change', () => {
  panel.lang = language.value;
});
show();
