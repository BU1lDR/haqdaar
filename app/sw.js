// The copy of the page's own files that the browser keeps, so the page opens quickly and still opens when the connection drops (/privacy says so under "What this site keeps").
// The server puts two lines in front of this file: VERSION, which changes whenever any kept file does, and FILES, the addresses kept. See app/web.py.
// It keeps the two pages, their code, their fixed wording and their styles. It never keeps anything typed or chosen, and never an answer from /api/: those addresses are not in FILES, so they are never touched.
// Plain JavaScript of 2017 or older, as the page's other scripts are: no module, nothing newer than the oldest phone the page still runs on.
const CACHE = 'claim-navigator-' + VERSION;

// Fetch each kept file once into this version's copy. One file that cannot be fetched fails the whole install, so the old copy stays whole instead of a new one with a hole in it.
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

// A new version replaces the old copy at once. Only this site's own copies are removed: the name starts with ours and is not this version's.
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((name) => name.indexOf('claim-navigator-') === 0 && name !== CACHE).map((name) => caches.delete(name))))
    .then(() => self.clients.claim()));
});

// A kept address is answered from the copy, whatever the query (the page reads ?lang= itself); anything else, and anything that is not a plain GET of this site, goes to the network as if there were no worker.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || FILES.indexOf(url.pathname) < 0) return;
  event.respondWith(caches.match(url.pathname, { cacheName: CACHE, ignoreVary: true }).then((kept) => kept || fetch(event.request)));
});
