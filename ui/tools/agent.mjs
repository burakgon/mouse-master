// The Mouse Master that is installed here already knows the mice, and how each of them is set. The window asks it for that, and
// hears from it what the hand does with buttons that no browser knows of. Nothing is ever changed through here: only two words
// are said to it, `state` and `hello`. Numbers that belong to one device alone stay where they are.
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';

// Only a test puts something else in its place.
const PLACE = process.env.MOUSE_MASTER_SOCKET ?? (process.platform === 'darwin' ? join(homedir(), 'Library/Application Support/Mouse Master/agent.sock') : null);
const pick = (x, all) => Object.fromEntries(all.filter((k) => x?.[k] !== undefined && x[k] !== null).map((k) => [k, x[k]]));

/** What the window may know of it. */
function tells(s) {
  const mice = (s.devices ?? []).filter((d) => d.kind !== 'keyboard' && d.name).map((d) => {
    const own = s.config?.devices?.[d.id] ?? {};
    const [st, caps] = [d.state ?? {}, d.capabilities ?? {}];
    const fw = (d.firmware ?? []).find((f) => f.kind === 0) ?? d.firmware?.[0];
    return {
      name: d.name, maker: 'Logitech', link: { bluetooth: 'Bluetooth', usb: 'Cable' }[d.connection?.transport] ?? 'Receiver', battery: d.battery?.percent ?? null, charging: !!d.battery?.charging, here: !!d.online,
      buttons: (d.controls ?? []).length + 2, wheel: true, side: !!caps.thumbwheel,
      setup: {
        firmware: fw?.version, controls: (d.controls ?? []).map((c) => c.key), can: pick(caps, ['dpi', 'smartShift', 'smartShiftTorque', 'haptics', 'hosts', 'thumbwheel', 'thumbwheelTap', 'thumbwheelTouch']),
        now: { ...pick(st, ['dpi', 'wheelMode', 'smartShiftThreshold', 'smartShiftTorque', 'smoothScrolling', 'haptics', 'hapticsLevel', 'currentHost']), hosts: (st.hosts ?? []).map((h) => ({ name: h.paired ? h.name : '' })) },
        settings: own.settings ?? {}, bindings: own.bindings ?? {}, profiles: (own.profiles ?? []).map((p) => pick(p, ['name', 'apps', 'enabled', 'bindings', 'dpi'])),
      },
    };
  });
  const may = s.permissions ?? {};
  return { mice, app: { general: s.config?.general ?? {}, hears: !may.inputMonitoringNeeded || !!may.inputMonitoring, presses: may.accessibility !== false } };
}
/** One line after the other, as long as it is there. */
function talks(first, hears, gone) {
  const s = connect(PLACE);
  let text = '';
  s.setEncoding('utf8');
  s.on('connect', () => s.write(`${JSON.stringify(first)}\n`));
  s.on('data', (d) => {
    const all = (text + d).split('\n');
    text = all.pop();
    for (const l of all) {
      let m;
      try { m = JSON.parse(l); } catch { continue; }
      hears(m);
    }
  });
  s.on('error', () => {}), s.on('close', gone);
  return s;
}
/** What it knows now; or nothing, if it is not running. */
export const asks = () =>
  new Promise((ok) => {
    if (!PLACE) return ok(null);
    const over = (v) => (clearTimeout(late), s.destroy(), ok(v));
    const late = setTimeout(() => over(null), 700);
    const s = talks({ id: 1, cmd: 'state' }, (m) => m.re === 1 && over(m.state ? tells(m.state) : null), () => over(null));
  });

// Following it. There is one line to it for all windows, and none as long as nobody looks.
const ears = new Set();
let line = null;
let again = null;
let was = '';
let mice = new Map();
const say = (m) => ears.forEach((f) => f(m));
function opens() {
  clearTimeout(again);
  if (!PLACE || line) return;
  let [x, y, soon] = [0, 0, null];
  const heard = (m) => {
    if (m.state) {
      mice = new Map(m.state.devices.map((d) => [d.id, { name: d.name, dpi: d.state?.dpi || 1000 }]));
      const now = JSON.stringify(tells(m.state));
      if (was && now !== was) say({ k: 'state' });
      was = now;
      return;
    }
    const of = mice.get(m.device);
    if (!of) return;
    if (m.event === 'button') say({ k: 'button', of: of.name, id: m.control, on: !!m.pressed });
    else if (m.event === 'gesture') say({ k: 'way', of: of.name, id: m.control, way: m.gesture });
    else if (m.event === 'motion') {
      // How far the hand has gone, in mm. A few of them go together.
      (x += (m.dx / of.dpi) * 25.4), (y += (m.dy / of.dpi) * 25.4);
      soon ??= setTimeout(() => (say({ k: 'moves', of: of.name, x: +x.toFixed(3), y: +y.toFixed(3) }), (x = y = 0), (soon = null)), 7);
    }
  };
  line = talks({ id: 1, cmd: 'hello', flag: true }, heard, () => {
    // Whatever is held down now nobody will hear coming up.
    if (line) say({ k: 'gone' });
    (line = null), (was = '');
    if (ears.size) again = setTimeout(opens, 3000);
  });
}
/** Says what happens as long as it is wanted. Gives back what ends it. */
export function follows(ear) {
  ears.add(ear);
  opens();
  return () => {
    ears.delete(ear);
    if (ears.size) return;
    clearTimeout(again);
    line?.destroy(), (line = null), (was = '');
  };
}
