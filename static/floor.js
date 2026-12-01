// A classic script, not a module, in the oldest JavaScript: it runs in any browser and shows the message in the page if this one is too old for the page's own code.
// It asks for what sets the floor (Chrome 93, see the README): modules, Object.hasOwn, replaceChildren and :focus-visible.
// A browser that passes gets "can-run" added to the page's root element, which is what lets the style sheet show a ring while the page's own scripts are still coming.
// Once the page has loaded, such a browser is also asked to keep a copy of the page's own files (the worker is app/sw.js, at /sw.js), so that the page opens quickly and still opens when
// the connection drops. The copy holds the page's code, its fixed wording and its styles, and nothing about the person's case. A browser with no workers (an old one, or a page not served
// over HTTPS) or one that refuses just has no copy: the person is told nothing. It is this file's job, not a file of its own, because every file costs a first visit about 520 bytes of headers.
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
    window.addEventListener('load', function () {
      try {
        var asked = navigator.serviceWorker.register('/sw.js');
        if (asked && asked.catch) asked.catch(function () {});
      } catch (e) {}
    });
    return;
  }
  var note = document.getElementById('old-browser');
  if (note) note.hidden = false;
})();
