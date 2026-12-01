// What a person would answer on a picture screen (static/flow.js) if the card were already filled in as `want`: the card's own answers, in the form the screen takes
// them (see `answer`). Shared by the data tests (flow.test.mjs) and the browser scenes (browser/page.mjs); it holds no tests of its own.
export function answerFrom(want, screen) {
  if (screen.kind === 'balance') return { low: want.accounts[screen.account].low, high: want.accounts[screen.account].high };
  if (screen.kind === 'another') return want.accounts.length > screen.account + 1;
  return (screen.account === undefined ? want : want.accounts[screen.account])[screen.field.key];
}
