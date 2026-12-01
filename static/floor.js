// A classic script, not a module, in the oldest JavaScript: it runs in any browser and shows the message in the page if this one is too old for the page's own code.
// It asks for what sets the floor (Chrome 93, see the README): modules, Object.hasOwn, replaceChildren and :focus-visible.
// A browser that passes gets "can-run" added to the page's root element, which is what lets the style sheet show a ring while the page's own scripts are still coming.
(function () {
  var fit = false;
  try {
    fit = 'noModule' in HTMLScriptElement.prototype &&
      typeof Object.hasOwn === 'function' &&
      typeof Element.prototype.replaceChildren === 'function' &&
      typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('selector(:focus-visible)') === true;
  } catch (e) {
    fit = false;
  }
  if (fit) {
    document.documentElement.className += ' can-run';
    return;
  }
  var note = document.getElementById('old-browser');
  if (note) note.hidden = false;
})();
