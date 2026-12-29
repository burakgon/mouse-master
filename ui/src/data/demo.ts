// Where there is no agent an example answers: a few mice of different makers, set in a way that is worth looking at. The
// pictures of the app are taken of it, and its tests run on it. Nothing in here knows a real mouse.
import type { AgentState, AppInfo, Config, Control, Device, DeviceConfig, HostRequest, Message, Reply, Request } from '../../../contract/types';
import linux from '../../../contract/examples/linux.json';
import mac from '../../../contract/examples/mac.json';

const asks = new URLSearchParams(location.search);
const os = asks.get('os') === 'linux' || (!asks.has('os') && /Linux/.test(navigator.userAgent)) ? 'linux' : 'mac';
const told = (os === 'mac' ? mac : linux) as unknown as AgentState;
const SIDES = ['right', 'middle', 'back', 'forward'];
const controls = (keys: string[]): Control[] => keys.map((key) => ({ key, name: key.replace('button-', 'Button '), gestures: true }));
const plain = (id: string, name: string, maker: string, transport: Device['connection']['transport'], percent: number | null, keys = SIDES): Device => ({
  id, name, maker, kind: 'mouse', plain: true, online: true, connection: { transport }, battery: percent === null ? null : { percent, charging: false }, controls: controls(keys), state: { hosts: [] },
  capabilities: os === 'mac' ? { pointerSpeed: true, smoothScroll: true, scrollSpeed: true, scrollAcceleration: true, scrollDirection: true, gestures: true } : { pointerSpeed: true, scrollSpeed: true, invertScroll: true, gestures: true },
});
const MICE: Device[] = [
  told.devices[0],
  plain('demo-viper', 'Razer Viper V3 Pro', 'Razer', 'receiver', 64),
  plain('demo-magic', 'Magic Mouse', 'Apple', 'bluetooth', 91, ['right']),
  plain('demo-upright', 'Anker Vertical Mouse', 'Anker', 'receiver', null),
  plain('demo-ball', 'Expert Mouse', 'Kensington', 'usb', null, ['right', 'middle', 'back']),
  plain('demo-dozen', 'Razer Naga V2 Pro', 'Razer', 'receiver', 38, ['right', 'middle', ...Array.from({ length: 12 }, (_, i) => `button-${i + 6}`)]),
  { ...told.devices[1], name: 'Office Mouse', controls: controls(['right', 'middle']) },
];
const does = (id: string) => ({ type: 'builtin', id }) as const;
const moves = (up: string, down: string, left: string, right: string, click: string) => ({ type: 'gestures', mode: 'directional', up: does(up), down: does(down), left: does(left), right: does(right), click: does(click) }) as const;
const fresh = (buttons: DeviceConfig['bindings']['buttons'] = {}): DeviceConfig => ({ settings: {}, bindings: { buttons }, profiles: [] });
const first = (id: string): DeviceConfig => {
  if (id === told.devices[0].id) return structuredClone(told.config.devices[id]);
  if (id === 'demo-viper') return { ...fresh({ right: moves('new-tab', 'close-tab', 'previous-tab', 'next-tab', 'right-click') }), settings: { pointerSpeed: 1.2 } };
  if (id === 'demo-dozen') return fresh(Object.fromEntries(['back', 'forward', 'copy', 'paste', 'undo', 'screenshot-region', 'mission-control', 'play-pause', 'mute', 'new-tab', 'close-tab', 'escape'].map((x, i) => [`button-${i + 6}`, does(x)])));
  return fresh();
};
const APPS: [string, string, string, string][] = [
  ['Safari', 'com.apple.Safari', 'org.gnome.Epiphany', '#3b9cf0'], ['Firefox', 'org.mozilla.firefox', 'org.mozilla.firefox', '#ff8a3c'], ['Blender', 'org.blenderfoundation.blender', 'org.blender.Blender', '#f0852d'], ['Music', 'com.apple.Music', 'org.kde.elisa', '#fb5c74'],
  ['Code', 'com.microsoft.VSCode', 'code', '#2f9ce0'], ['Figma', 'com.figma.Desktop', 'figma-linux', '#a259ff'], ['Mail', 'com.apple.mail', 'org.kde.kmail2', '#4aa8ff'], ['Notes', 'com.apple.Notes', 'org.gnome.Notes', '#f5c84a'], ['Calendar', 'com.apple.iCal', 'org.gnome.Calendar', '#ff6259'], ['Terminal', 'com.apple.Terminal', 'org.kde.konsole', '#9aa0a6'],
];
const infos: AppInfo[] = APPS.map(([name, m, l]) => ({ name, id: os === 'mac' ? m : l }));
/** Its first letter, on its colour. */
const icon = (id: string) => {
  const [name, , , colour] = APPS.find(([, m, l]) => m === id || l === id) ?? [id, '', '', '#8a8a8a'];
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect x="10" y="10" width="108" height="108" rx="26" fill="${colour}"/><text x="64" y="87" font-family="-apple-system,Inter,sans-serif" font-weight="700" font-size="64" text-anchor="middle" fill="#fff">${name[0]}</text></svg>`)}`;
};

/** `?mice=none`, or the ids of some; `?locked`, `?paused`, `?ready`, `?news`, `?far`: how it is at the beginning. `?late`: it only answers after `agent.comes()`. */
export function begin(tell: (m: Message) => void): (r: Request | HostRequest) => Promise<Reply> {
  const which = asks.get('mice');
  const devices = structuredClone(MICE.filter((d) => !which || which.split(',').includes(d.id)));
  if (asks.has('far')) devices[0].online = false;
  const state: AgentState = {
    ...structuredClone(told), devices, permissions: { hear: !asks.has('locked'), press: !asks.has('locked') }, news: asks.get('news') || null,
    config: { version: 1, general: { ...told.config.general, paused: asks.has('paused') }, devices: Object.fromEntries(MICE.map((d) => [d.id, first(d.id)])) },
    update: { phase: asks.has('ready') ? 'ready' : 'idle', available: asks.has('ready'), latestVersion: asks.has('ready') ? '9.0' : told.agentVersion, progress: 0, checkedAt: Date.now() },
  };
  let soon = 0;
  const push = () => (clearTimeout(soon), (soon = window.setTimeout(() => tell({ event: 'state', state: structuredClone(state) }), 30)));
  const of = (id: string) => state.devices.find((d) => d.id === id);
  /** What a mouse does with how it is set. */
  const obeys = (id: string) => {
    const d = of(id);
    const c = state.config.devices[id]?.settings;
    if (!d || !c) return;
    const s = d.state;
    if (d.capabilities.dpi && c.dpi) s.dpi = c.dpi;
    if (d.capabilities.smartShift && c.wheelMode) s.wheelMode = c.wheelMode;
    if (d.capabilities.haptics) (s.haptics = c.haptics ?? s.haptics), (s.hapticsLevel = c.hapticsLevel ?? s.hapticsLevel);
  };
  /** Everything it was ever asked for. */
  const asked: (Request | HostRequest)[] = [];
  let comes = () => {};
  const here = asks.has('late') ? new Promise<void>((f) => (comes = f)) : null;
  Object.assign(window, { agent: { state, push, tell, asked, comes: () => comes() } });
  return async (r) => {
    if (r.cmd !== 'state') asked.push(r);
    const ok: Reply = { ok: true };
    if (r.cmd === 'hello' || r.cmd === 'state') await here;
    switch (r.cmd) {
      case 'hello': case 'state': return { ok: true, state: structuredClone(state) };
      case 'set-device-config': (state.config.devices[r.device] = structuredClone(r.deviceConfig)), obeys(r.device); break;
      case 'set-general': state.config.general = { ...r.general }; break;
      case 'set-config': state.config = JSON.parse(r.name) as Config; break;
      case 'switch-host': { const d = of(r.device); if (d) (d.online = r.host === d.state.currentHost); break; }
      case 'set-host-name': { const h = of(r.device)?.state.hosts?.find((x) => x.index === r.host); if (h) h.name = r.name; break; }
      case 'reset-device': (state.config.devices[r.device] = first(r.device)), obeys(r.device); break;
      case 'forget-device': (state.devices = state.devices.filter((d) => d.id !== r.device)), delete state.config.devices[r.device]; break;
      case 'allow': state.permissions[r.name] = true; break;
      case 'check-updates': return { ok: true, text: 'This is the newest' };
      case 'seen-news': state.news = null; break;
      // The app was opened to show something.
      case 'ready': if (asks.has('show')) tell({ event: 'show', name: asks.get('show')! }); return ok;
      case 'set-start': state.start = r.flag; break;
      case 'apps': return { ok: true, text: JSON.stringify(infos) };
      case 'icon': return { ok: true, text: icon(r.name) };
      case 'shortcuts': return { ok: true, text: JSON.stringify(['Start focus', 'Text to desk', 'Lights off']) };
      case 'record': case 'pick': case 'open': case 'save': return { ok: false };
      default: return ok;
    }
    push();
    return ok;
  };
}
