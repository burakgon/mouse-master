// Everything a button can do: what the two apps can do today, in the words that people use for it.
export type Os = 'mac' | 'linux';
export type Group = 'Your own' | 'Desktops' | 'Getting around' | 'Editing' | 'Tabs' | 'Zoom' | 'Windows and apps' | 'Music and screen' | 'System' | 'Clicks and scrolling' | 'The mouse itself' | 'Turning';
/** What a mouse can do, and another one can not. */
export type Skill = 'free' | 'hosts' | 'speed' | 'battery';
export interface Act {
  id: string;
  name: string;
  linux?: string;
  group: Group;
  keys?: string;
  lkeys?: string;
  /** It goes both ways, so a wheel can do it. */
  dial?: boolean;
  /** Other words somebody may type for it. */
  also?: string;
  only?: Os;
  /** It asks for something first. */
  asks?: 'keys' | 'text' | 'open' | 'run' | 'shortcut' | 'several';
  needs?: Skill;
  /** It only makes sense between two others. */
  step?: boolean;
}
const a = (id: string, name: string, group: Group, more: Partial<Act> = {}): Act => ({ id, name, group, ...more });
const mac = 'mac' as const;
const linux = 'linux' as const;

export const ACTS: Act[] = [
  a('dial-side', 'Scroll sideways', 'Turning', { dial: true, also: 'horizontal smooth' }),
  a('dial-zoom', 'Zoom', 'Turning', { dial: true, also: 'smooth bigger smaller' }),
  a('dial-steps', 'Zoom in steps', 'Turning', { dial: true, keys: '⌘ +  ⌘ −', lkeys: 'Ctrl +  Ctrl −', also: 'bigger smaller' }),
  a('dial-volume', 'Volume', 'Turning', { dial: true, also: 'sound loud quiet' }),
  a('dial-brightness', 'Brightness', 'Turning', { dial: true, also: 'light screen dim' }),
  a('dial-tabs', 'Tabs', 'Turning', { dial: true, also: 'browser switch' }),
  a('dial-spaces', 'Desktops', 'Turning', { dial: true, also: 'spaces workspace' }),
  a('dial-undo', 'Undo and redo', 'Turning', { dial: true, also: 'history back' }),
  a('dial-tracks', 'Songs', 'Turning', { dial: true, also: 'tracks music next previous' }),
  a('dial-native', 'As it came', 'Turning', { dial: true, also: 'default native macos horizontal scroll' }),
  a('dial-two', 'Two of your own', 'Turning', { dial: true, also: 'custom actions left right' }),

  a('keys', 'Press keys', 'Your own', { asks: 'keys', also: 'keyboard shortcut hotkey' }),
  a('open', 'Open something', 'Your own', { asks: 'open', also: 'launch app file website link' }),
  a('text', 'Type text', 'Your own', { asks: 'text', also: 'write snippet' }),
  a('shortcut', 'Run a shortcut', 'Your own', { asks: 'shortcut', only: mac, also: 'shortcuts automation' }),
  a('command', 'Run a command', 'Your own', { asks: 'run', also: 'shell script terminal' }),
  a('several', 'Several in a row', 'Your own', { asks: 'several', also: 'macro sequence steps multiple chain one after the other' }),
  a('wait', 'Wait a moment', 'Your own', { step: true, also: 'pause delay' }),
  a('kept', 'Something of your own', 'Your own', { step: true }),

  a('mission-control', 'Mission Control', 'Desktops', { linux: 'Overview', also: 'all windows expose' }),
  a('app-expose', 'Windows of this app', 'Desktops', { also: 'app expose present' }),
  a('present-all-windows', 'All windows', 'Desktops', { only: linux, also: 'present every desktop' }),
  a('show-desktop', 'Show desktop', 'Desktops', { also: 'hide everything clear' }),
  a('desktop-grid', 'All desktops', 'Desktops', { only: linux, also: 'grid workspaces' }),
  a('space-left', 'Previous desktop', 'Desktops', { keys: '⌃ ←', also: 'previous space workspace left' }),
  a('space-right', 'Next desktop', 'Desktops', { keys: '⌃ →', also: 'next space workspace right' }),
  a('workspace-up', 'Desktop above', 'Desktops', { only: linux, also: 'workspace up' }),
  a('workspace-down', 'Desktop below', 'Desktops', { only: linux, also: 'workspace down' }),
  a('apps', 'All apps', 'Desktops', { linux: 'App launcher', also: 'launchpad menu start' }),
  a('app-switcher', 'Next app', 'Desktops', { keys: '⌘ ⇥', lkeys: 'Alt Tab', also: 'switch switcher window' }),
  a('notification-center', 'Notifications', 'Desktops', { also: 'center messages', only: mac }),
  a('spotlight', 'Search', 'Desktops', { keys: '⌘ Space', lkeys: 'Alt F2', also: 'spotlight krunner find open' }),

  a('back', 'Back', 'Getting around', { keys: '⌘ [', lkeys: 'Alt ←', also: 'previous page' }),
  a('forward', 'Forward', 'Getting around', { keys: '⌘ ]', lkeys: 'Alt →', also: 'next page' }),
  a('page-up', 'Page up', 'Getting around', { keys: '⇞', lkeys: 'PgUp' }),
  a('page-down', 'Page down', 'Getting around', { keys: '⇟', lkeys: 'PgDn' }),
  a('home', 'Top of page', 'Getting around', { keys: '⌘ ↑', lkeys: 'Home', also: 'start' }),
  a('end', 'End of page', 'Getting around', { keys: '⌘ ↓', lkeys: 'End', also: 'bottom' }),
  a('return', 'Return', 'Getting around', { linux: 'Enter', keys: '↩', lkeys: 'Enter' }),
  a('escape', 'Escape', 'Getting around', { keys: '⎋', lkeys: 'Esc' }),

  a('copy', 'Copy', 'Editing', { keys: '⌘ C', lkeys: 'Ctrl C' }),
  a('cut', 'Cut', 'Editing', { keys: '⌘ X', lkeys: 'Ctrl X' }),
  a('paste', 'Paste', 'Editing', { keys: '⌘ V', lkeys: 'Ctrl V' }),
  a('paste-plain', 'Paste as plain text', 'Editing', { keys: '⌥ ⇧ ⌘ V', lkeys: 'Ctrl Shift V', also: 'plain match style' }),
  a('undo', 'Undo', 'Editing', { keys: '⌘ Z', lkeys: 'Ctrl Z' }),
  a('redo', 'Redo', 'Editing', { keys: '⇧ ⌘ Z', lkeys: 'Ctrl Shift Z' }),
  a('select-all', 'Select all', 'Editing', { keys: '⌘ A', lkeys: 'Ctrl A', also: 'all mark' }),
  a('find', 'Find', 'Editing', { keys: '⌘ F', lkeys: 'Ctrl F', also: 'search' }),
  a('save', 'Save', 'Editing', { keys: '⌘ S', lkeys: 'Ctrl S' }),
  a('new', 'New document', 'Editing', { keys: '⌘ N', lkeys: 'Ctrl N' }),
  a('print', 'Print', 'Editing', { keys: '⌘ P', lkeys: 'Ctrl P' }),
  a('delete', 'Delete', 'Editing', { only: linux, lkeys: 'Del', also: 'remove' }),

  a('new-tab', 'New tab', 'Tabs', { keys: '⌘ T', lkeys: 'Ctrl T' }),
  a('close-tab', 'Close tab', 'Tabs', { keys: '⌘ W', lkeys: 'Ctrl W', also: 'window' }),
  a('reopen-tab', 'Reopen tab', 'Tabs', { keys: '⇧ ⌘ T', lkeys: 'Ctrl Shift T', also: 'reopen closed' }),
  a('next-tab', 'Next tab', 'Tabs', { keys: '⌃ ⇥', lkeys: 'Ctrl Tab' }),
  a('previous-tab', 'Previous tab', 'Tabs', { keys: '⌃ ⇧ ⇥', lkeys: 'Ctrl Shift Tab' }),
  a('refresh', 'Reload', 'Tabs', { keys: '⌘ R', lkeys: 'F5', also: 'refresh' }),

  a('zoom-in', 'Zoom in', 'Zoom', { keys: '⌘ +', lkeys: 'Ctrl +', also: 'bigger' }),
  a('zoom-out', 'Zoom out', 'Zoom', { keys: '⌘ −', lkeys: 'Ctrl −', also: 'smaller' }),
  a('zoom-reset', 'Actual size', 'Zoom', { keys: '⌘ 0', lkeys: 'Ctrl 0', also: 'reset' }),

  a('fullscreen', 'Full screen', 'Windows and apps', { keys: '⌃ ⌘ F', lkeys: 'F11' }),
  a('tile-left', 'Left half', 'Windows and apps', { keys: 'fn ⌃ ←', lkeys: 'Meta ←', also: 'tile window snap' }),
  a('tile-right', 'Right half', 'Windows and apps', { keys: 'fn ⌃ →', lkeys: 'Meta →', also: 'tile window snap' }),
  a('tile-fill', 'Fill the screen', 'Windows and apps', { keys: 'fn ⌃ F', lkeys: 'Meta PgUp', also: 'maximise maximize tile' }),
  a('tile-center', 'Centre', 'Windows and apps', { keys: 'fn ⌃ C', only: mac, also: 'center window' }),
  a('minimize', 'Minimise', 'Windows and apps', { keys: '⌘ M', lkeys: 'Meta PgDn', also: 'minimize small' }),
  a('toggle-floating', 'Float', 'Windows and apps', { only: linux, also: 'floating window tiling' }),
  a('window-previous-desktop', 'Window to previous desktop', 'Windows and apps', { only: linux, also: 'move workspace' }),
  a('window-next-desktop', 'Window to next desktop', 'Windows and apps', { only: linux, also: 'move workspace' }),
  a('close-window', 'Close window', 'Windows and apps', { keys: '⌘ W', lkeys: 'Alt F4' }),
  a('hide-app', 'Hide app', 'Windows and apps', { keys: '⌘ H', only: mac }),
  a('new-window', 'New window', 'Windows and apps', { keys: '⌘ N', only: mac }),
  a('quit-app', 'Quit app', 'Windows and apps', { keys: '⌘ Q', only: mac, also: 'exit end' }),
  a('finder', 'Finder', 'Windows and apps', { linux: 'Files', also: 'folder open file manager' }),
  a('terminal', 'Terminal', 'Windows and apps', { also: 'console shell', only: mac }),
  a('calculator', 'Calculator', 'Windows and apps'),

  a('play-pause', 'Play / pause', 'Music and screen', { also: 'music stop' }),
  a('next-track', 'Next song', 'Music and screen', { also: 'track skip' }),
  a('previous-track', 'Previous song', 'Music and screen', { also: 'track' }),
  a('stop-media', 'Stop', 'Music and screen', { only: linux, also: 'music media' }),
  a('volume-up', 'Louder', 'Music and screen', { also: 'volume up' }),
  a('volume-down', 'Quieter', 'Music and screen', { also: 'volume down' }),
  a('mute', 'Mute', 'Music and screen', { also: 'silent sound off' }),
  a('mic-mute', 'Mute the microphone', 'Music and screen', { only: linux, also: 'mic' }),
  a('brightness-up', 'Brighter', 'Music and screen', { also: 'brightness up' }),
  a('brightness-down', 'Darker', 'Music and screen', { also: 'brightness down' }),

  a('screenshot-region', 'Screenshot area', 'System', { keys: '⇧ ⌘ 4', also: 'region' }),
  a('screenshot-screen', 'Screenshot', 'System', { keys: '⇧ ⌘ 3', only: mac, also: 'screen' }),
  a('screenshot', 'Record screen', 'System', { keys: '⇧ ⌘ 5', linux: 'Screenshot', also: 'screenshot record video' }),
  a('lock-screen', 'Lock screen', 'System', { keys: '⌃ ⌘ Q', lkeys: 'Meta L' }),
  a('display-sleep', 'Display off', 'System', { also: 'sleep dark screen' }),
  a('emoji', 'Emoji', 'System', { keys: '⌃ ⌘ Space', lkeys: 'Meta .', also: 'symbols smile' }),
  a('look-up', 'Look up', 'System', { keys: '⌃ ⌘ D', only: mac, also: 'dictionary translate' }),
  a('quick-note', 'Quick note', 'System', { keys: 'fn Q', only: mac }),
  a('input-source', 'Next language', 'System', { keys: '⌃ Space', only: mac, also: 'input source keyboard layout' }),
  a('clipboard-history', 'Clipboard', 'System', { only: linux, also: 'history klipper copied' }),
  a('night-light', 'Night light', 'System', { only: linux, also: 'warm blue' }),
  a('do-not-disturb', 'Do not disturb', 'System', { only: linux, also: 'quiet notifications' }),

  a('left-click', 'Click', 'Clicks and scrolling', { also: 'left button' }),
  a('right-click', 'Right-click', 'Clicks and scrolling', { also: 'context menu secondary button' }),
  a('middle-click', 'Middle click', 'Clicks and scrolling', { also: 'wheel button new tab' }),
  a('double-click', 'Double click', 'Clicks and scrolling', { also: 'open' }),
  a('scroll-up', 'Scroll up', 'Clicks and scrolling', { also: 'wheel' }),
  a('scroll-down', 'Scroll down', 'Clicks and scrolling', { also: 'wheel' }),
  a('scroll-left', 'Scroll left', 'Clicks and scrolling', { also: 'wheel sideways' }),
  a('scroll-right', 'Scroll right', 'Clicks and scrolling', { also: 'wheel sideways' }),

  a('precise', 'Slow pointer', 'The mouse itself', { needs: 'speed', also: 'precision sniper exact dpi shift while held' }),
  a('dpi', 'One speed', 'The mouse itself', { needs: 'speed', also: 'dpi pointer set' }),
  a('dpi-cycle', 'Next speed', 'The mouse itself', { needs: 'speed', also: 'dpi pointer cycle faster slower' }),
  a('dpi-up', 'Faster pointer', 'The mouse itself', { needs: 'speed', also: 'dpi speed up' }),
  a('dpi-down', 'Slower pointer', 'The mouse itself', { needs: 'speed', also: 'dpi speed down' }),
  a('wheel-mode-toggle', 'Free wheel', 'The mouse itself', { needs: 'free', also: 'ratchet free spin clicks loosen' }),
  a('smartshift-toggle', 'Let go when spun', 'The mouse itself', { needs: 'free', also: 'smartshift free spin' }),
  a('smooth-scroll-toggle', 'Smooth scrolling', 'The mouse itself', { also: 'on off' }),
  a('scroll-direction-toggle', 'Turn scrolling round', 'The mouse itself', { also: 'direction natural' }),
  a('show-battery', 'Battery level', 'The mouse itself', { needs: 'battery', also: 'charge' }),
  a('host', 'Go to', 'The mouse itself', { needs: 'hosts', also: 'computer easy switch host' }),
  a('next-host', 'Next computer', 'The mouse itself', { needs: 'hosts', also: 'easy switch host' }),
  a('mouse-master', 'Mouse Master', 'The mouse itself', { also: 'settings open' }),
  a('nothing', 'Nothing', 'The mouse itself', { also: 'off disable none' }),
];
export const ACT = new Map(ACTS.map((x) => [x.id, x]));
const GROUPS: Group[] = ['Your own', 'Desktops', 'Getting around', 'Editing', 'Tabs', 'Zoom', 'Windows and apps', 'Music and screen', 'System', 'Clicks and scrolling', 'The mouse itself', 'Turning'];
/** Behind what is shown stands what is meant, wherever that is not the same: `keys|⌘C`, and then which keys those are. */
export const SEP = '\u001f';
/** What a computer is called that the mouse can go to: whoever keeps their names says so. */
export const called = { computer: (n: number) => `computer ${n}` };
/** What the apps are called, by what the system calls them; and who can say it. */
export const titles = { of: new Map<string, string>(), asks: (): void => {} };
/** An app by its name, a file by what it is called, a page by where it is. */
export function shown(target: string): string {
  if (/^https?:/.test(target)) return target.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  const known = titles.of.get(target.toLowerCase());
  if (known) return known;
  if (!target.includes('/')) titles.asks();
  return (target.split('/').filter(Boolean).pop() ?? target).replace(/\.(app|desktop)$/, '');
}
export const nameOf = (id: string | undefined, os: Os): string => {
  const x = id ? ACT.get(id.split('|')[0]) : undefined;
  if (!x) return '';
  const own = id!.includes('|') ? id!.slice(id!.indexOf('|') + 1).split(SEP)[0] : '';
  if (own && x.id === 'dpi') return `${(+own).toLocaleString('en')} dpi`;
  if (own && x.id === 'host') return `Go to ${called.computer(+own)}`;
  if (own && x.id === 'open') return `Open ${shown(own)}`;
  if (own && x.id === 'wait') return `Wait ${+own / 1000} s`;
  if (own && x.id === 'several') {
    const all = doings(id);
    const [one, two] = all.map((s) => nameOf(s, os));
    return all.length > 2 ? `${one} and ${all.length - 1} more` : two ? `${one}, ${two}` : (one ?? x.name);
  }
  return own ? (x.asks === 'text' ? `Type “${own}”` : x.asks === 'run' || x.asks === 'shortcut' ? `Run ${own}` : own) : os === 'linux' ? (x.linux ?? x.name) : x.name;
};
export const keysOf = (x: Act, os: Os) => (os === 'linux' ? (x.lkeys ?? (x.keys && !/[⌘⌥⌃⇧]|fn/.test(x.keys) ? x.keys : '')) : (x.keys ?? ''));

const plainly = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** What works on this desktop, as the agent says it; or `null`, if all of it does. */
export const here = { works: null as Set<string> | null };
const OWN = new Set(ACTS.filter((x) => x.group === 'Your own' || x.dial).map((x) => x.id)).add('nothing').add('precise').add('dpi').add('host');
OWN.delete('text');
export const works = (id: string, os: Os): boolean => {
  const x = ACT.get(id);
  return !!x && (!x.only || x.only === os) && (!here.works || OWN.has(id) || here.works.has(id));
};
/** Which jobs there are for it, those that suit it first. `dial`: only those that go both ways, or only the others. `row`: those that can be one of several in a row. */
export function jobs(os: Os, dial: boolean, can: (x: Skill) => boolean, looks = '', first: string[] = [], row = false): Act[] {
  const q = plainly(looks.trim());
  const all = ACTS.filter((x) => works(x.id, os) && dial === !!x.dial && (!x.needs || can(x.needs)) && (row ? !ALONE.includes(x.id) : !x.step));
  if (!q) return all.sort((x, y) => GROUPS.indexOf(x.group) - GROUPS.indexOf(y.group));
  const rank = (x: Act) => {
    const name = plainly(nameOf(x.id, os));
    return name.startsWith(q) ? 0 : name.split(' ').some((w) => w.startsWith(q)) ? 1 : name.includes(q) ? 2 : plainly(x.also ?? '').split(' ').some((w) => w.startsWith(q)) ? 3 : plainly(x.group).startsWith(q) ? 4 : 9;
  };
  return all.map((x) => [x, rank(x)] as const).filter(([, r]) => r < 9).sort((x, y) => x[1] - y[1] + (first.includes(y[0].id) ? 0.5 : 0) - (first.includes(x[0].id) ? 0.5 : 0)).map(([x]) => x);
}

// Several of them, one after the other ----------------------------------------------------------------------------------------------------
export const inRow = (ids: readonly string[]) => `several|${JSON.stringify(ids)}`;
export function stepsOf(id: string | undefined): string[] {
  if (!id?.startsWith('several|')) return [];
  try {
    return (JSON.parse(id.slice(8)) as string[]).filter((x) => ACT.has(x.split('|')[0]));
  } catch {
    return [];
  }
}
export const isWait = (id: string) => id.startsWith('wait|');
/** Those of them that do something: a pause is only between two others. */
export const doings = (id: string | undefined) => stepsOf(id).filter((x) => !isWait(x));
/** These are never one of several. */
const ALONE = ['several', 'nothing', 'precise', 'dpi', 'kept'];
/** Some that are worth a button, for whoever has never thought of it. */
export interface Ready { name: string; ids: string[]; /** These buttons suggest it. */ on: string[] }
export const READY: Ready[] = [
  { name: 'Look up what is marked', ids: ['copy', 'new-tab', 'paste', 'return'], on: ['back', 'right', 'gesture', 'k6'] },
  { name: 'Take it to the next app', ids: ['copy', 'app-switcher', 'wait|200', 'paste'], on: ['forward', 'pad', 'k12'] },
  { name: 'Copy all of it', ids: ['select-all', 'copy'], on: ['wheel', 'middle'] },
  { name: 'Leave the desk', ids: ['mute', 'lock-screen'], on: ['mode', 'tap'] },
];
/** What often comes after it. */
const THEN: Record<string, string[]> = {
  copy: ['paste', 'app-switcher', 'new-tab', 'spotlight'], cut: ['paste', 'app-switcher'], 'select-all': ['copy', 'cut', 'paste'], paste: ['return', 'save', 'app-switcher'], 'paste-plain': ['return', 'save', 'app-switcher'],
  'app-switcher': ['wait', 'paste', 'copy'], 'new-tab': ['paste', 'text', 'wait'], 'new-window': ['paste', 'text', 'wait'], new: ['paste', 'text'], find: ['paste', 'text', 'return'], spotlight: ['wait', 'paste', 'text', 'return'],
  open: ['wait', 'paste', 'text'], text: ['return', 'wait'], return: ['wait', 'app-switcher'], wait: ['paste', 'return', 'text'], save: ['close-window', 'app-switcher'], mute: ['lock-screen', 'display-sleep'], 'play-pause': ['lock-screen', 'display-sleep'],
  'screenshot-region': ['app-switcher', 'paste'], 'close-tab': ['app-switcher', 'new-tab'], 'show-desktop': ['open', 'lock-screen'],
};
export function nextTo(ids: readonly string[], os: Os): string[] {
  const last = ids[ids.length - 1]?.split('|')[0];
  const all = last ? [...(THEN[last] ?? []), 'paste', 'return', 'app-switcher', 'wait', 'copy', 'new-tab', 'save'] : ['copy', 'select-all', 'new-tab', 'spotlight', 'open', 'mute'];
  return [...new Set(all)].filter((id) => id !== last && works(id, os)).slice(0, 6);
}

/** What a hand gets that holds a button down and moves: four jobs that belong together, or one that goes on as long as it moves. */
export interface Set_ {
  id: string;
  name: string;
  /** Where there is little room. */
  short?: string;
  sign: string;
  mode: 'ways' | 'page' | 'zoom';
  up?: string;
  down?: string;
  left?: string;
  right?: string;
  /** It goes on as long as the hand goes up or down. */
  tall?: boolean;
  far?: number;
}
export const SETS: Set_[] = [
  { id: 'desktops', name: 'Desktops', sign: 'mission-control', mode: 'ways', up: 'mission-control', down: 'app-expose', left: 'space-left', right: 'space-right' },
  { id: 'music', name: 'Music', sign: 'play-pause', mode: 'ways', up: 'volume-up', down: 'volume-down', left: 'previous-track', right: 'next-track', tall: true, far: 5 },
  { id: 'windows', name: 'Windows', sign: 'tile-left', mode: 'ways', up: 'tile-fill', down: 'minimize', left: 'tile-left', right: 'tile-right' },
  { id: 'tabs', name: 'Tabs', sign: 'new-tab', mode: 'ways', up: 'new-tab', down: 'close-tab', left: 'previous-tab', right: 'next-tab' },
  { id: 'page', name: 'Move the page', short: 'Page', sign: 'page', mode: 'page' },
  { id: 'zoom', name: 'Zoom', sign: 'zoom-in', mode: 'zoom' },
];
