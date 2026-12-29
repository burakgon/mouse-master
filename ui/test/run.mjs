// npm test [part …] : the whole window in a real browser, on the example agent, with real clicks. The clock is led by hand and
// nothing is drawn, so hours of it take seconds and no graphics card is needed. The parts run side by side, one for each core.
//   AT_ONCE=4                fewer of them
//   CHROME=/path/to/chrome   another browser than the one that is found
//   SHOW=1                   with light, and with a picture of what went wrong
import { existsSync, readdirSync } from 'node:fs';
import { availableParallelism, homedir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { parts } from './parts.mjs';

const since = performance.now();
const only = process.argv.slice(2);
const MASTER = 'b042-4A1C22E0';
/** Chrome itself, or the newest one that Playwright has brought. */
function browser() {
  if (process.env.CHROME) return { executablePath: process.env.CHROME };
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (existsSync(mac) || existsSync('/usr/bin/google-chrome')) return { channel: 'chrome' };
  const all = join(homedir(), process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright');
  const last = existsSync(all) && readdirSync(all).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => +a.slice(9) - +b.slice(9)).pop();
  if (!last) throw new Error('No Chrome here. Install it, or say where one is: CHROME=…');
  const at = join(all, last);
  const of = ['chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium', 'chrome-linux64/chrome', 'chrome-linux/chrome'];
  return { executablePath: of.map((x) => join(at, x)).find(existsSync) };
}

const server = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, root: new URL('..', import.meta.url).pathname, logLevel: 'error', server: { port: 0, host: '127.0.0.1' } });
await server.listen();
const base = server.resolvedUrls.local[0];
const chrome = await chromium.launch({ ...browser(), headless: true, args: ['--enable-unsafe-swiftshader'] });

/** One window. `real`: with light, and by the clock on the wall. `is` waits until something is so, `tap` presses something, `press` a button of the real mouse. */
async function open(name, { url = '', keep, size = [690, 877], calm = false, real = false, before } = {}) {
  const context = await chrome.newContext({ viewport: { width: size[0], height: size[1] }, reducedMotion: calm ? 'reduce' : 'no-preference' });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const bad = [];
  page.on('pageerror', (e) => bad.push(`threw: ${e.stack ?? e}`));
  page.on('console', (m) => m.type() === 'error' && bad.push(`said: ${m.text()}`));
  // Whoever is known already is not met again.
  if (keep !== null) await context.addInitScript((k) => localStorage.getItem('mouse-master') ?? localStorage.setItem('mouse-master', k), JSON.stringify({ met: true, mouse: MASTER, knows: true, os: 'mac', ...keep }));
  if (before) await context.addInitScript(before);
  const start = async () => {
    await page.goto(`${base}?${real ? '' : `${process.env.SHOW ? '' : 'blind&'}film&`}${/os=/.test(url) ? '' : 'os=mac&'}${url}`);
    await page.waitForFunction(() => window.ready);
    if (!real) await go(1400);
  };
  const go = (ms) => page.evaluate((n) => void window.__go(n), ms);
  const cdp = await context.newCDPSession(page);
  let [x, y] = [300, 300];
  const to = async (a, b) => { [x, y] = [a, b]; await page.mouse.move(a, b, { steps: 3 }); };
  const at = async (css) => {
    const el = page.locator(css).first();
    await el.scrollIntoViewIfNeeded();
    const r = await el.boundingBox();
    await to(r.x + r.width / 2, r.y + r.height / 2);
  };
  const BUTTONS = { left: 1, right: 2, middle: 4, back: 8, forward: 16 };
  const mouse = (type, button) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button, buttons: type === 'mousePressed' ? BUTTONS[button] : 0, clickCount: 1 });
  const t = {
    page, go, to, at, start,
    down: (b) => mouse('mousePressed', b), up: (b) => mouse('mouseReleased', b),
    press: async (b = 'left') => { await mouse('mousePressed', b); await go(70); await mouse('mouseReleased', b); await go(500); },
    tap: async (css) => { await at(css); await mouse('mousePressed', 'left'); await mouse('mouseReleased', 'left'); await go(500); },
    type: async (text) => { await page.keyboard.type(text); await go(100); },
    key: async (k) => { await page.keyboard.press(k); await go(500); },
    run: (f, x) => page.evaluate(f, x),
    /** Something is so, or becomes so within a moment. */
    is: async (what, f, x) => {
      for (let i = 0; i < 60; i++) {
        if (await page.evaluate(f, x).catch(() => false)) return;
        await go(80), await new Promise((r) => setTimeout(r, 12));
      }
      const now = await page.evaluate(() => { const s = window.get(); return JSON.stringify({ at: s.at, open: s.open, way: s.way, app: s.app, mouse: s.mouse, word: window.stage.word, hint: document.querySelector('.hint')?.textContent }); });
      bad.push(`${what}: not so. It is ${now}`);
      if (process.env.SHOW) await page.screenshot({ path: `test-${name}-${bad.length}.png` });
    },
    shot: (file) => page.screenshot({ path: file }),
  };
  await start();
  return { t, bad, close: () => context.close() };
}

let wrong = 0;
async function one(name, { how, run }) {
  const from = performance.now();
  let bad = [];
  try {
    const w = await open(name, how);
    bad = w.bad;
    await run(w.t).catch((e) => bad.push(String(e.stack ?? e)));
    await w.close();
  } catch (e) {
    bad.push(String(e.stack ?? e));
  }
  wrong += bad.length;
  console.log(`${bad.length ? '✗' : '✓'} ${name.padEnd(12)} ${((performance.now() - from) / 1000).toFixed(1)} s${bad.map((b) => `\n    ${b.split('\n').slice(0, 4).join('\n    ')}`).join('')}`);
}
// As many at once as there are cores: more of them would only wait for each other.
const all = Object.entries(parts).filter(([name]) => !only.length || only.includes(name));
await Promise.all(Array.from({ length: +(process.env.AT_ONCE ?? availableParallelism()) }, async () => {
  for (let next = all.shift(); next; next = all.shift()) await one(...next);
}));
await chrome.close();
await server.close();
console.log(wrong ? `${wrong} wrong` : `All right, ${((performance.now() - since) / 1000).toFixed(1)} s`);
process.exit(wrong ? 1 : 0);
