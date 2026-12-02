// A very small Chrome DevTools Protocol driver, used by the browser tests of the voice control and the counter sheet: start a
// headless browser, drive one page.
// Test code. Nothing here ships, and it needs no package: Node has WebSocket and fetch built in.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Call `read` until it returns something truthy; say what was being waited for if it never does. */
export async function waitFor(read, label, ms = 4000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    last = await read();
    if (last) return last;
    await sleep(25);
  }
  throw new Error(`timed out waiting for ${label}; the last value was ${JSON.stringify(last)}`);
}

const KEYS = {
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
  Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
};

export async function launch(executable) {
  const profile = mkdtempSync(join(tmpdir(), 'voice-browser-'));
  // A throwaway profile, a fake microphone that is allowed without a prompt, and no background traffic of the browser's own.
  const child = spawn(executable, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update', '--disable-sync',
    'about:blank',
  ], { stdio: 'ignore' });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  const failedToStart = new Promise((_, reject) => child.once('error', reject));

  const portFile = join(profile, 'DevToolsActivePort');
  const [port, path] = await Promise.race([
    waitFor(() => {
      // The browser makes this file while we poll for it: it may not exist yet, or may still be open for writing (EBUSY on Windows).
      let text = '';
      try {
        text = readFileSync(portFile, 'utf8');
      } catch (error) {
        if (!['ENOENT', 'EBUSY', 'EPERM', 'EACCES'].includes(error.code)) throw error;
      }
      const lines = text.trim().split('\n');
      return lines.length >= 2 && lines;
    }, 'the browser to start', 20000),
    failedToStart,
  ]);

  const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('could not connect to the browser')), { once: true });
  });

  let lastId = 0;
  const pending = new Map();
  const listeners = new Set();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(`${message.error.message} (${message.error.code})`));
      else resolve(message.result);
    } else {
      for (const listener of listeners) listener(message);
    }
  });
  socket.addEventListener('close', () => {
    for (const { reject } of pending.values()) reject(new Error('the browser closed the connection'));
    pending.clear();
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++lastId;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const call = (method, params) => send(method, params, sessionId);

  const events = []; // everything the page reported since the last navigation
  const paused = []; // requests held back by intercept()
  listeners.add((message) => {
    if (message.sessionId !== sessionId) return;
    events.push(message);
    if (message.method === 'Fetch.requestPaused') paused.push({ ...message.params, done: false });
  });
  const next = (method) => new Promise((resolve) => {
    const listener = (message) => {
      if (message.sessionId === sessionId && message.method === method) {
        listeners.delete(listener);
        resolve(message.params);
      }
    };
    listeners.add(listener);
  });
  for (const domain of ['Page', 'Runtime', 'Log', 'Network', 'Accessibility']) await call(`${domain}.enable`);
  // A headless page has no window focus of its own; without this, :focus and :focus-visible would never match.
  await call('Emulation.setFocusEmulationEnabled', { enabled: true });

  const page = {
    /** A script that runs in every page before its own scripts. */
    before: (source) => call('Page.addScriptToEvaluateOnNewDocument', { source }),

    async goto(url) {
      events.length = 0;
      const loaded = next('Page.loadEventFired');
      const { errorText } = await call('Page.navigate', { url });
      if (errorText) throw new Error(`could not open ${url}: ${errorText}`);
      await loaded;
    },

    async eval(expression) {
      const { result, exceptionDetails } = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (exceptionDetails) throw new Error(`in the page: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
      return result.value;
    },

    until: (expression, label, ms) => waitFor(() => page.eval(expression), label, ms),

    /** A real key press: the browser treats it like a user's, so focus moves and buttons activate as they would. */
    async key(name, { shift = false } = {}) {
      if (!KEYS[name]) throw new Error(`no key called ${name}`);
      const event = { ...KEYS[name], modifiers: shift ? 8 : 0 };
      // Keys that type a character go down as keyDown (which also sends the character); the rest as rawKeyDown.
      await call('Input.dispatchKeyEvent', { type: event.text ? 'keyDown' : 'rawKeyDown', ...event });
      await call('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
    },

    /** Text typed into the focused field, replacing the selection. */
    type: (text) => call('Input.insertText', { text }),

    /** From now on, hold every request that matches the pattern (the voice API unless another is given) until the test lets it go (see held). */
    intercept: (urlPattern = '*/api/voice/*') => call('Fetch.enable', { patterns: [{ urlPattern }] }),

    async held(part) {
      const request = await waitFor(() => paused.find((r) => !r.done && r.request.url.includes(part)), `a request to ${part}`);
      const finish = (method, params) => {
        request.done = true;
        return call(method, { requestId: request.requestId, ...params });
      };
      return {
        url: request.request.url,
        /** What the page sent, as text (null when it sent nothing). */
        body: request.request.postData ?? null,
        release: () => finish('Fetch.continueRequest'),
        /** Answer for the server: a status, a JSON body and, if wanted, more headers as { name: value }. */
        answer: (status, body, headers = {}) => finish('Fetch.fulfillRequest', {
          responseCode: status,
          responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, ...Object.entries(headers).map(([name, value]) => ({ name, value }))],
          body: Buffer.from(JSON.stringify(body)).toString('base64'),
        }),
      };
    },

    async reset() {
      await call('Fetch.disable');
      paused.length = 0;
      events.length = 0;
    },

    /**
     * Console errors and warnings, uncaught exceptions, security (policy) reports and failed requests. Cancelled requests are not failures.
     * The browser's own request for a site icon is ignored: the demo page has none, and that is not what these checks are about.
     */
    problems() {
      return events.flatMap(({ method, params }) => {
        if (method === 'Runtime.exceptionThrown') return [`exception: ${params.exceptionDetails.exception?.description ?? params.exceptionDetails.text}`];
        if (method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(params.type)) {
          return [`console.${params.type}: ${params.args.map((arg) => arg.value ?? arg.description).join(' ')}`];
        }
        if (method === 'Log.entryAdded' && ['error', 'warning'].includes(params.entry.level)) {
          if (params.entry.url?.endsWith('/favicon.ico')) return [];
          return [`${params.entry.source} ${params.entry.level}: ${params.entry.text} ${params.entry.url ?? ''}`.trim()];
        }
        if (method === 'Network.loadingFailed' && !params.canceled) return [`request failed: ${params.errorText}`];
        return [];
      });
    },

    /** Ids of the requests the page itself gave up on (compare with requests()[n].id). */
    aborted: () => events.filter(({ method, params }) => method === 'Network.loadingFailed' && params.canceled).map(({ params }) => params.requestId),

    /** Every request the page made, in order, with lower-case header names. */
    requests: () => events.filter((event) => event.method === 'Network.requestWillBeSent').map(({ params }) => ({
      id: params.requestId,
      method: params.request.method,
      url: params.request.url,
      headers: Object.fromEntries(Object.entries(params.request.headers).map(([name, value]) => [name.toLowerCase(), value])),
      hasBody: Boolean(params.request.hasPostData),
    })),

    async cookies() {
      return (await call('Network.getAllCookies')).cookies;
    },

    /** The browser's own idea of everything with one of these roles: role, name and description, from its accessibility tree. */
    async ax(roles) {
      const { nodes } = await call('Accessibility.getFullAXTree');
      return nodes
        .filter((node) => !node.ignored && roles.includes(node.role?.value))
        .map((node) => ({ role: node.role.value, name: node.name?.value ?? '', description: node.description?.value ?? '' }));
    },

    /** The status regions the browser's accessibility tree reports, each with how politely it announces a change and whether it reads out all of its text. */
    async live() {
      const { nodes } = await call('Accessibility.getFullAXTree');
      const property = (node, name) => node.properties?.find((entry) => entry.name === name)?.value?.value;
      return nodes
        .filter((node) => !node.ignored && node.role?.value === 'status')
        .map((node) => ({ role: node.role.value, live: property(node, 'live'), atomic: property(node, 'atomic') }));
    },

    /** Each control's role and name, in reading order. */
    async controls() {
      return (await page.ax(['button', 'combobox', 'textbox', 'timer'])).map(({ role, name }) => ({ role, name }));
    },

    /** The page as the browser would print it on A4 (the page's own @page size wins), as bytes of a PDF. */
    async pdf() {
      const { data } = await call('Page.printToPDF', { paperWidth: 8.27, paperHeight: 11.69, preferCSSPageSize: true, printBackground: true });
      return Buffer.from(data, 'base64');
    },

    /** Every open tab of the browser, as { targetId, url }. */
    async targets() {
      const { targetInfos } = await send('Target.getTargets');
      return targetInfos.filter(({ type }) => type === 'page').map(({ targetId, url }) => ({ targetId, url }));
    },

    /** Another tab (never the one being driven), once one has an address containing `part`: evaluate in it, then close it. */
    async tab(part) {
      const found = await waitFor(async () => (await page.targets()).find(({ targetId: id, url }) => id !== targetId && url.includes(part)), `another tab at ${part}`);
      const { sessionId: other } = await send('Target.attachToTarget', { targetId: found.targetId, flatten: true });
      await send('Runtime.enable', {}, other);
      return {
        async eval(expression) {
          const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, other);
          if (exceptionDetails) throw new Error(`in the other tab: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
          return result.value;
        },
        close: () => send('Target.closeTarget', { targetId: found.targetId }),
      };
    },

    async close() {
      try {
        await Promise.race([send('Browser.close'), sleep(3000)]);
      } catch {
        // the connection closes as the browser quits
      }
      child.kill();
      await Promise.race([exited, sleep(5000)]);
      try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch {
        // a throwaway profile left in the temp folder is not worth failing a run for
      }
    },
  };
  return page;
}
