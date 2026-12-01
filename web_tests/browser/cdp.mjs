// A small driver for a real headless browser (Chrome or Edge) over the DevTools protocol, for the page scenes in page.mjs.
// Node's own WebSocket and nothing else. It sends real mouse and key events, so a click lands where the layout puts the element
// (a button under another element is a failure here, as it would be for a person).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const fatal = (message) => Object.assign(new Error(message), { fatal: true });

/** Poll `read` until it gives something truthy. A thrown error means "not yet", except a fatal one (the browser is gone). */
export async function waitFor(read, label, ms = 4000) {
  const end = Date.now() + ms;
  let last;
  for (;;) {
    try {
      const got = await read();
      if (got) return got;
    } catch (e) {
      if (e.fatal) throw e;
      last = e;
    }
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}${last ? ` (last error: ${last.message})` : ''}`);
    await sleep(25);
  }
}

const KEYS = {
  Tab: { key: 'Tab', code: 'Tab', vk: 9 },
  Enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' },
  ' ': { key: ' ', code: 'Space', vk: 32, text: ' ' },
  Escape: { key: 'Escape', code: 'Escape', vk: 27 },
  Backspace: { key: 'Backspace', code: 'Backspace', vk: 8 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
};

/** End every process that was given the profile folder `dir`: the browser and its helpers, wherever they were started from. */
function stopBrowserIn(dir) {
  const [command, args] = process.platform === 'win32'
    ? ['powershell', ['-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:BROWSER_DIR) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }']]
    : ['pkill', ['-f', '--', dir]];
  spawnSync(command, args, { env: { ...process.env, BROWSER_DIR: dir }, stdio: 'ignore' });
}

export async function launch(executable) {
  const dir = mkdtempSync(join(tmpdir(), 'navigator-browser-'));
  const child = spawn(executable, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--disable-default-apps',
    '--mute-audio', 'about:blank',
  ], { stdio: 'ignore' });
  // Edge 158 starts a detached copy of itself and exits with code 0 within a few milliseconds, so the first process going is a failure only
  // when its exit code is not 0. The copy is the browser: it writes the port file, and it is stopped by the profile folder it was given.
  let failed = false;
  const exited = new Promise((done) => child.once('exit', (code) => { failed = code !== 0; done(); }));
  const cleanUp = async () => {
    child.kill();
    await Promise.race([exited, sleep(5000)]);
    stopBrowserIn(dir);
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  };

  let ws;
  try {
    const file = join(dir, 'DevToolsActivePort');
    const [port, path] = await waitFor(() => {
      if (failed) throw fatal('the browser exited before it was ready');
      if (!existsSync(file)) return null;
      const lines = readFileSync(file, 'utf8').trim().split(/\r?\n/);
      return lines.length >= 2 ? lines : null;
    }, 'the browser to start', 20000);
    ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('could not connect to the browser')); });
  } catch (e) {
    await cleanUp();
    throw e;
  }

  let next = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id === undefined) return listeners.forEach((l) => l(m));
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (p) m.error ? p.no(new Error(`${p.method}: ${m.error.message}`)) : p.ok(m.result);
  };
  ws.onclose = () => {
    for (const p of pending.values()) p.no(fatal('the browser closed'));
    pending.clear();
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    const id = ++next;
    pending.set(id, { ok, no, method });
    try {
      ws.send(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) }));
    } catch {
      pending.delete(id);
      no(fatal('the browser closed'));
    }
  });

  /** A page in its own browser context, so cookies and storage never carry from one scene to the next. */
  async function newPage() {
    const { browserContextId } = await send('Target.createBrowserContext');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    const seen = { problems: [], requests: [], responses: new Map(), loads: 0 };
    let held = null; // where the left button is held down (press), until release
    const hear = ({ sessionId: from, method, params: p }) => {
      if (from !== sessionId) return;
      if (method === 'Page.loadEventFired') seen.loads += 1;
      else if (method === 'Runtime.exceptionThrown') seen.problems.push(`exception: ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`);
      else if (method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(p.type)) {
        seen.problems.push(`console.${p.type}: ${p.args.map((a) => a.value ?? a.description).join(' ')}`);
      } else if (method === 'Log.entryAdded' && ['error', 'warning'].includes(p.entry.level)) seen.problems.push(`log.${p.entry.level}: ${p.entry.text} ${p.entry.url ?? ''}`.trim());
      else if (method === 'Network.loadingFailed' && !p.canceled) seen.problems.push(`request failed: ${p.errorText} ${p.blockedReason ?? ''}`.trim());
      else if (method === 'Network.requestWillBeSent') seen.requests.push({ url: p.request.url, method: p.request.method, type: p.type });
      else if (method === 'Network.responseReceived') {
        const encoding = Object.entries(p.response.headers).find(([name]) => name.toLowerCase() === 'content-encoding')?.[1];
        seen.responses.set(p.requestId, { url: p.response.url, status: p.response.status, type: p.type, encoding, body: 0, bytes: 0 });
      } else if (method === 'Network.dataReceived' && seen.responses.has(p.requestId)) seen.responses.get(p.requestId).body += p.encodedDataLength;
      else if (method === 'Network.loadingFinished' && seen.responses.has(p.requestId)) seen.responses.get(p.requestId).bytes = p.encodedDataLength;
    };
    listeners.add(hear);
    await Promise.all(['Page', 'Runtime', 'Log', 'Network', 'Accessibility'].map((d) => call(`${d}.enable`)));
    await call('Emulation.setFocusEmulationEnabled', { enabled: true });
    await call('Page.bringToFront');

    const page = {
      async goto(url) {
        const before = seen.loads;
        await call('Page.navigate', { url });
        await waitFor(() => seen.loads > before, `${url} to load`, 15000);
      },
      /** Run a function in the page (its arguments must be JSON) and give back what it returns. */
      async eval(fn, ...args) {
        const expression = typeof fn === 'string' ? fn : `(${fn})(...${JSON.stringify(args)})`;
        const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(`in the page: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
        return r.result.value;
      },
      /** Run a function in every page this scene opens, before the page's own scripts do: a stand-in for what the browser would have there (its speech, say). Its arguments must be JSON. */
      before: (fn, ...args) => call('Page.addScriptToEvaluateOnNewDocument', { source: `(${fn})(...${JSON.stringify(args)})` }),
      /** Wait until the function, run in the page, gives something truthy; give that back. */
      until: (label, fn, ...args) => waitFor(() => page.eval(fn, ...args), label),
      /** Move onto the element and hold the left button down on it, so what the page shows while it is pressed can be read. `release()` lets go. */
      async press(selector) {
        const place = () => page.eval((s) => {
          const el = document.querySelector(s);
          if (!el) return { why: 'is not on the page' };
          el.scrollIntoView({ block: 'center', inline: 'center' });
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) return { why: 'has no size' };
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          const top = document.elementFromPoint(x, y);
          return el === top || el.contains(top) ? { x, y } : { why: `is covered by ${top?.tagName}${top?.id ? `#${top.id}` : ''}` };
        }, selector);
        // A control that fills in when the server's first reply comes (the voice control asks what it can do, each time it is put on the page) moves what is
        // below it. So the click goes where the element has stopped moving: the same place twice, a moment apart.
        let at = await place();
        for (let tries = 0; tries < 25 && !at.why; tries++) {
          await new Promise((resolve) => setTimeout(resolve, 30));
          const again = await place();
          const still = !again.why && again.x === at.x && again.y === at.y;
          at = again;
          if (still) break;
        }
        if (at.why) throw new Error(`cannot click ${selector}: it ${at.why}`);
        await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
        await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 });
        held = at;
      },
      /** Let go of the button `press` holds: on the element, which is a click, or with `away` somewhere else on the page, which is not a click on it. */
      async release({ away = false } = {}) {
        const at = away ? { x: 1, y: 1 } : held;
        if (!at) throw new Error('no button is held');
        held = null;
        if (away) await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
        await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 });
      },
      async click(selector) {
        await page.press(selector);
        await page.release();
      },
      /** Pretend the reader has set a preference in the system, such as { 'prefers-reduced-motion': 'reduce' }. */
      media: (features) => call('Emulation.setEmulatedMedia', { features: Object.entries(features).map(([name, value]) => ({ name, value })) }),
      focus: (selector) => page.eval((s) => { const el = document.querySelector(s); if (!el) throw new Error(`no ${s}`); el.focus(); return document.activeElement === el; }, selector),
      type: (text) => call('Input.insertText', { text }),
      /** Replace what is in a field by typing `text` into it. */
      async fill(selector, text) {
        await page.focus(selector);
        await page.eval((s) => document.querySelector(s).select(), selector);
        if (text === '') await page.key('Backspace');
        else await page.type(text);
      },
      async key(name, { shift = false } = {}) {
        const k = KEYS[name];
        if (!k) throw new Error(`unknown key ${name}`);
        const base = { key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk, modifiers: shift ? 8 : 0 };
        await call('Input.dispatchKeyEvent', { type: k.text ? 'keyDown' : 'rawKeyDown', ...base, ...(k.text && { text: k.text, unmodifiedText: k.text }) });
        await call('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
      },
      /** Pick an option of a <select> the way the browser reports it: the value changes, then input and change fire. */
      choose: (selector, value) => page.eval((s, v) => {
        const el = document.querySelector(s);
        if (!el) throw new Error(`no ${s}`);
        el.value = v;
        if (el.value !== v) throw new Error(`${s} has no option ${v}`);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }, selector, value),
      setViewport: (width, height, mobile = false) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }),
      async shot(file) {
        const { cssContentSize: s } = await call('Page.getLayoutMetrics');
        const { data } = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: s.width, height: s.height, scale: 1 } });
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, Buffer.from(data, 'base64'));
      },
      /** The accessibility tree as the browser builds it: what a screen reader would be told. */
      async ax() {
        const { nodes } = await call('Accessibility.getFullAXTree');
        return nodes.filter((n) => !n.ignored).map((n) => ({
          role: n.role?.value,
          name: n.name?.value ?? '',
          props: Object.fromEntries((n.properties ?? []).map((p) => [p.name, p.value.value])),
        }));
      },
      async cookies() {
        return (await call('Network.getAllCookies')).cookies;
      },
      /** Any DevTools command, for a script that measures (slowing the network or the processor, say). The scenes do not use it. */
      cdp: call,
      requests: () => seen.requests.slice(),
      /** What the server answered, in the order the answers began: the status the browser reports (a file it already holds shows as 304 for a script or a style, and as 200 for a page), the content-encoding named, the body bytes that came over the wire (none for a file the browser holds) and all the bytes that came (headers too). */
      responses: () => [...seen.responses.values()],
      /** What the browser complained about (script errors, console errors and warnings, blocked or failed loads), less what a scene expects. */
      problems: ({ allow = [] } = {}) => seen.problems.filter((p) => !allow.some((a) => p.includes(a))),
      async close() {
        listeners.delete(hear);
        await call('Target.closeTarget', { targetId }).catch(() => {});
        await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
      },
    };
    return page;
  }

  return {
    newPage,
    async close() {
      await send('Browser.close').catch(() => {});
      await cleanUp();
    },
  };
}
