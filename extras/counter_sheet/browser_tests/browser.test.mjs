// The counter sheet and its link in a real browser: headless Chromium driven over the DevTools protocol, real key presses, the real
// route on the local demo server, and the browser's own print-to-PDF to count pages.
// test_browser.py starts the demo server and runs this file with the SHEET_* variables below. Test code; nothing here ships.
// SHEET_PDF_DIR (optional) is a folder to keep the PDFs the browser prints, for a look.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, waitFor } from '../../voice/browser_tests/cdp.mjs';

const { SHEET_BROWSER, SHEET_DEMO_URL, SHEET_TITLE_EN, SHEET_TITLE_HI, SHEET_PDF_DIR } = process.env;
for (const [name, value] of Object.entries({ SHEET_BROWSER, SHEET_DEMO_URL, SHEET_TITLE_EN, SHEET_TITLE_HI })) {
  assert.ok(value, `${name} is not set; run this through extras/counter_sheet/test_browser.py`);
}
const ORIGIN = new URL(SHEET_DEMO_URL).origin;
const DEMO_PATH = new URL(SHEET_DEMO_URL).pathname;
const TITLE = { en: SHEET_TITLE_EN, hi: SHEET_TITLE_HI };
// What the link says, as a person reads it (the link's own wording; the project owner reviewed the Hindi on 25 November 2026).
const BUTTON = { en: 'Open the claim checklist for the bank counter', hi: 'बैंक काउंटर के लिए दावा-सूची खोलें' };
const HINT = { en: 'Opens a printable page in a new tab.', hi: 'प्रिंट करने योग्य पेज नए टैब में खुलता है।' };
// Every address either page may ask for: its own files, the sample cases, the sheet and its stylesheet. Nothing from anywhere else.
const OWN_PATH = /^\/(static\/extras\/counter_sheet\/[a-z0-9-]+\.(js|css|html)|demo\/fixtures\.json|api\/sheet(\/style\.css)?|favicon\.ico)$/;
// A bound, not a promise: the page count depends on the fonts and the browser, so this only catches a sheet that has run away.
// Measured on Windows 11 with Edge (Segoe UI, Nirmala UI): page one of an account is 1 page, or 2 for the densest sample (two routes of 7 and 4
// papers and two notes, exactly at the bank's limit); with its details, 2 to 5 pages per account sheet. The bounds leave room for wider fonts.
const FRONT_PAGES_AT_MOST = 2;
const PAGES_PER_SHEET_AT_MOST = 8;

let page;
before(async () => {
  page = await launch(SHEET_BROWSER);
});
after(() => page?.close());

// ---- helpers ----

const samples = () => page.eval("fetch('/demo/fixtures.json').then((response) => response.json())");
const buttons = async () => (await page.ax(['button'])).map(({ name, description }) => ({ name, description }));

/** The browser's own idea of the buttons on the page (name and description), once it agrees with `expected`. */
async function buttonsAre(expected) {
  let latest;
  try {
    await waitFor(async () => JSON.stringify((latest = await buttons())) === JSON.stringify(expected), 'the accessibility tree to name the button', 2000);
  } catch {
    assert.deepEqual(latest, expected);
  }
}

/**
 * Pages in a PDF the browser wrote: the page objects, which must agree with the count the root of the page tree declares.
 * The writer nests the tree once a document has more than 8 pages (the first node it writes is then one of eight pages, not the root).
 */
function pageCount(pdf) {
  const text = pdf.toString('latin1');
  const objects = text.match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0;
  const root = (text.match(/<<[^<>]*\/Type\s*\/Pages[^<>]*>>/g) ?? []).find((node) => !/\/Parent\b/.test(node));
  const declared = Number(root?.match(/\/Count\s+(\d+)/)?.[1]);
  assert.ok(objects > 0 && declared === objects, `could not read the page count: ${objects} page objects, the page tree declares ${declared}`);
  return objects;
}

/** The page count with every account sheet cut down to its first element, so that only a page break between the sheets can make two sheets two pages. */
async function pagesWithSheetsCutDown() {
  await page.eval("document.querySelectorAll('.sheet').forEach((sheet) => { while (sheet.children.length > 1) sheet.lastElementChild.remove(); })");
  return pageCount(await page.pdf());
}

/** The page count with every element that matches `selector` taken off the page. Hidden through the property: the sheet's content security policy allows no style element and no style attribute. */
async function pagesWithout(selector) {
  await page.eval(`document.querySelectorAll(${JSON.stringify(selector)}).forEach((el) => { el.hidden = true; })`);
  return pageCount(await page.pdf());
}

/** Post a stored sample case to the sheet route the way the link does, but into this tab, and wait for the sheet to be on screen. */
async function openSheet(name, lang) {
  await page.goto(SHEET_DEMO_URL);
  await page.eval(`(async () => {
    const { case: sample } = (await (await fetch('/demo/fixtures.json')).json())[${JSON.stringify(name)}];
    const form = Object.assign(document.createElement('form'), { method: 'post', action: '/api/sheet' });
    for (const [field, value] of [['case', JSON.stringify(sample)], ['lang', ${JSON.stringify(lang)}]]) {
      form.append(Object.assign(document.createElement('input'), { type: 'hidden', name: field, value }));
    }
    document.body.append(form);
    form.submit();
  })()`);
  await waitFor(
    () => page.eval("location.pathname === '/api/sheet' && document.readyState === 'complete'").catch(() => false),
    `the sheet for ${name} in ${lang}`,
    10000,
  );
}

// ---- the link ----

test('the link opens the sheet for the chosen case in a new tab, from the keyboard', async () => {
  await page.goto(SHEET_DEMO_URL);
  await page.until("document.querySelector('counter-sheet-link button')?.getClientRects().length > 0", 'the link to show its button');
  await buttonsAre([{ name: BUTTON.en, description: HINT.en }]);
  const all = await samples();

  await page.key('Tab'); // the case picker
  await page.key('Tab'); // the language picker
  await page.key('ArrowDown'); // English to Hindi
  await page.until("document.querySelector('counter-sheet-link').lang === 'hi'", 'the link to switch to Hindi');
  await buttonsAre([{ name: BUTTON.hi, description: HINT.hi }]);

  await page.key('Tab'); // the link's button
  assert.equal(await page.eval('document.activeElement.className'), 'csl-button');
  const chosen = await page.eval("document.getElementById('sample-case').value");
  await page.key('Enter');

  const tab = await page.tab('/api/sheet');
  try {
    // The tab is listed at its address before the sheet has come: until then it holds a blank page, which is also "complete".
    // (Seen on 1 Dec 2026: with the machine busier, two whole-suite runs in a row read lang '' and no sheets from that blank page.)
    await waitFor(() => tab.eval("location.pathname === '/api/sheet' && document.readyState === 'complete'").catch(() => false), 'the sheet to load in the new tab', 10000);
    const shown = await tab.eval(`({
      lang: document.documentElement.lang,
      title: document.title,
      sheets: document.querySelectorAll('.sheet').length,
      scripts: document.scripts.length,
      opener: window.opener,
      referrer: document.referrer,
    })`);
    assert.deepEqual(shown, { lang: 'hi', title: TITLE.hi, sheets: all[chosen].result.plans.length, scripts: 0, opener: null, referrer: '' });
  } finally {
    await tab.close();
  }
  assert.equal(await page.eval('location.pathname'), DEMO_PATH, 'the first tab stayed where it was');
  assert.deepEqual(page.problems(), []);
});

// ---- the sheet, as the browser prints it ----

for (const [lang, language] of [['en', 'English'], ['hi', 'Hindi']]) {
  test(`every sample case prints on A4 in ${language}`, async (t) => {
    await page.goto(SHEET_DEMO_URL);
    const all = await samples();
    assert.ok(Object.keys(all).length >= 3, 'the demo server offered fewer than the three stored samples');
    for (const [name, { result }] of Object.entries(all)) {
      const accounts = result.plans.length;
      await openSheet(name, lang);
      const shown = await page.eval(`({
        lang: document.documentElement.lang,
        title: document.title,
        sheets: document.querySelectorAll('.sheet').length,
        scripts: document.scripts.length,
        fontSize: getComputedStyle(document.documentElement).fontSize,
      })`);
      // 10pt is 13.3333px; the browser's own default would be 16px, so this shows the sheet's stylesheet was applied.
      assert.deepEqual(shown, { lang, title: TITLE[lang], sheets: accounts, scripts: 0, fontSize: '13.3333px' }, `${name} in ${language}`);
      assert.deepEqual(page.problems(), [], `${name} in ${language}`);
      for (const { url } of page.requests()) {
        const { origin, pathname } = new URL(url);
        assert.ok(origin === ORIGIN && OWN_PATH.test(pathname), `${name} in ${language} asked for ${url}`);
      }

      const pdf = await page.pdf();
      if (SHEET_PDF_DIR) {
        mkdirSync(SHEET_PDF_DIR, { recursive: true });
        writeFileSync(join(SHEET_PDF_DIR, `${name}-${lang}.pdf`), pdf);
      }
      const pages = pageCount(pdf);
      t.diagnostic(`${name} in ${language}: ${accounts} account sheet(s), ${pages} A4 page(s)`);
      assert.ok(pages >= accounts, `${name} in ${language}: ${pages} page(s) for ${accounts} account sheet(s), at least one each`);
      assert.ok(pages <= accounts * PAGES_PER_SHEET_AT_MOST, `${name} in ${language}: ${pages} pages for ${accounts} account sheet(s)`);
      // Page one of each account is what the family hands over at the counter: with the details taken off, an account is one page, or a
      // little more. The details start a page of their own, so they add at least one page for each account that has any.
      // This hides the details, so it comes before the cut-down.
      const withDetails = await page.eval("document.querySelectorAll('.details').length");
      const fronts = await pagesWithout('.details');
      t.diagnostic(`${name} in ${language}: ${fronts} page(s) with the details taken off`);
      assert.ok(fronts >= accounts && fronts <= accounts * FRONT_PAGES_AT_MOST, `${name} in ${language}: ${fronts} pages for page one of ${accounts} account sheet(s)`);
      assert.ok(pages >= fronts + withDetails, `${name} in ${language}: ${pages} pages in all, but ${fronts} for page one and ${withDetails} details parts`);
      // Each account sheet starts on a page of its own. Counting the full pages cannot show it (two sheets of 3.5 pages each take
      // 8 pages with or without the break), so cut every sheet down to one element first: now it is one page per account, or fewer.
      // This changes the page, so it comes last.
      if (accounts > 1) {
        assert.equal(await pagesWithSheetsCutDown(), accounts, `${name} in ${language}: the account sheets do not each start a new page`);
      }
    }
  });
}
