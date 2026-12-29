// Which mouse is in the hand? The system knows its name and how many buttons it has. Nothing else is asked for (no serial
// number, no address), and only pages of this computer can read the answer. The app itself will ask the same in Rust.
import { asks, follows } from './agent.mjs';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';

/** What a device says about itself: how many buttons, a wheel, a wheel that goes sideways. */
export function parts(hex) {
  const b = Buffer.from(hex, 'hex');
  const is = { buttons: 0, wheel: false, side: false };
  let [page, min, max, count] = [0, 0, 0, 0];
  let uses = [];
  for (let i = 0; i < b.length; ) {
    const head = b[i];
    if (head === 0xfe) { i += 3 + (b[i + 1] ?? 0); continue; }
    const size = [0, 1, 2, 4][head & 3];
    let v = 0;
    for (let k = 0; k < size; k++) v += (b[i + 1 + k] ?? 0) * 256 ** k;
    const item = head & 0xfc;
    if (item === 0x04) page = v;
    else if (item === 0x94) count = v;
    else if (item === 0x18) min = v;
    else if (item === 0x28) max = v;
    else if (item === 0x08) uses.push(size === 4 ? [Math.floor(v / 65536), v % 65536] : [page, v]);
    else if (item === 0x80) {
      if (page === 9 && !(v & 1)) is.buttons = Math.max(is.buttons, Math.min(count, max - min + 1));
      if (uses.some(([p, u]) => p === 1 && u === 0x38)) is.wheel = true;
      if (uses.some(([p, u]) => p === 12 && u === 0x238)) is.side = true;
      (uses = []), (min = max = 0);
    } else if (item === 0xa0 || item === 0xb0 || item === 0x90) (uses = []), (min = max = 0);
    i += 1 + size;
  }
  return is;
}
const run = (cmd, args) => new Promise((ok) => execFile(cmd, args, { maxBuffer: 1 << 26, timeout: 3000 }, (e, out) => ok(e ? '' : out)));
async function mac() {
  const all = (await run('ioreg', ['-r', '-c', 'IOHIDDevice', '-w0', '-l', '-d', '1'])).split(/\n(?=\s*\+-o )/);
  const found = [];
  for (const t of all) {
    const say = (k) => t.match(new RegExp(`"${k}" = "?([^"\\n]*)"?`))?.[1];
    if (say('PrimaryUsagePage') !== '1' || say('PrimaryUsage') !== '2' || say('Built-In') === 'Yes') continue;
    const link = say('Transport') ?? '';
    found.push({ name: say('Product') ?? '', maker: say('Manufacturer') ?? '', link: /bluetooth/i.test(link) ? 'Bluetooth' : /receiver/i.test(say('Product') ?? '') ? 'Receiver' : 'Cable', battery: Number(say('BatteryPercent')) || null, ...parts((say('ReportDescriptor') ?? '').replace(/[<>]/g, '')) });
  }
  return found;
}
async function linux() {
  const found = [];
  for (const t of (await readFile('/proc/bus/input/devices', 'utf8').catch(() => '')).split('\n\n')) {
    if (!/^H: Handlers=.*\bmouse\d/m.test(t) || !/^B: REL=/m.test(t)) continue;
    const keys = BigInt('0x' + (t.match(/^B: KEY=(.*)$/m)?.[1] ?? '0').split(' ').map((x, i) => (i ? x.padStart(16, '0') : x)).join(''));
    const rel = parseInt(t.match(/^B: REL=(.*)$/m)[1], 16);
    let buttons = 0;
    for (let i = 0x110n; i < 0x120n; i++) if ((keys >> i) & 1n) buttons++;
    found.push({ name: t.match(/^N: Name="(.*)"$/m)?.[1] ?? '', maker: '', link: /^I: Bus=0005/m.test(t) ? 'Bluetooth' : 'Cable', battery: null, buttons, wheel: !!(rel & (1 << 8)), side: !!(rel & (1 << 6)) });
  }
  return found;
}
export async function mice() {
  const all = await (process.platform === 'darwin' ? mac() : process.platform === 'linux' ? linux() : []);
  return all.filter((m) => m.name && !/track ?pad|touch ?pad|keyboard|virtual/i.test(m.name));
}
/** What the system knows; and what a Mouse Master knows that already runs here, if there is one. */
async function all() {
  const [seen, told] = await Promise.all([mice().catch(() => []), asks().catch(() => null)]);
  if (!told) return { mice: seen.map((m) => ({ ...m, here: true })) };
  const same = (a, b) => a.name.toLowerCase() === b.name.toLowerCase();
  // About a mouse that it knows it is right.
  return { mice: [...told.mice.filter((m) => m.here), ...seen.filter((m) => !told.mice.some((x) => same(x, m))).map((m) => ({ ...m, here: true })), ...told.mice.filter((m) => !m.here)], app: told.app };
}
/** Only for a page that comes from here, on this computer. */
const ours = (req) => /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host ?? '') && (!req.headers['sec-fetch-site'] || ['same-origin', 'none'].includes(req.headers['sec-fetch-site']));
/** The answers for the page. */
export const hears = () => {
  const on = (server) => {
    server.middlewares.use('/mouse.json', async (req, res) => {
      if (!ours(req)) return (res.statusCode = 403), res.end();
      res.setHeader('content-type', 'application/json'), res.setHeader('cache-control', 'no-store');
      res.end(JSON.stringify(await all()));
    });
    // What the hand does, as long as somebody looks.
    server.middlewares.use('/mouse-live', (req, res) => {
      if (!ours(req)) return (res.statusCode = 403), res.end();
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      res.socket?.setNoDelay(true), res.write(':\n\n');
      const ends = follows((m) => res.write(`data: ${JSON.stringify(m)}\n\n`));
      req.on('close', ends);
    });
  };
  return { name: 'hears', configureServer: on, configurePreviewServer: on };
};
