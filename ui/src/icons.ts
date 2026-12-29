// Small signs in two tones, all drawn on 20 by 20. What a sign means is also how it moves: the parts named `m-…` do their
// job in miniature when their string is struck.

const S = (d: string, size = 20) => `<svg class="sign" width="${size}" height="${size}" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">${d}</svg>`;
const pen = (w = 2) => `fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
const l = (d: string, c = '', w = 2) => `<path ${c && `class="${c}"`} d="${d}" ${pen(w)}/>`;
const f = (d: string, c = '') => `<path ${c && `class="${c}"`} d="${d}"/>`;
const r = (x: number, y: number, w: number, h: number, q: number, c = '') => `<rect ${c && `class="${c}"`} x="${x}" y="${y}" width="${w}" height="${h}" rx="${q}"/>`;
const o = (x: number, y: number, q: number, c = '') => `<circle ${c && `class="${c}"`} cx="${x}" cy="${y}" r="${q}"/>`;
const g = (c: string, ...d: string[]) => `<g class="${c}">${d.join('')}</g>`;

const frame = r(1.6, 3, 16.8, 14, 3.6, 'behind');
const disc = o(10, 10, 8.4, 'behind');
const sheet = f('M5.6 1.8h5.6l5 5v8.8a2.6 2.6 0 0 1-2.6 2.6h-8A2.6 2.6 0 0 1 3 15.6V4.4a2.6 2.6 0 0 1 2.6-2.6Z', 'behind');
const tab = f('M1.6 16.4V8a4.4 4.4 0 0 1 4.4-4.4h8A4.4 4.4 0 0 1 18.4 8v8.4c0 .4-.3.7-.7.7H2.3a.7.7 0 0 1-.7-.7Z', 'behind');
const arrow = (c = 'm-tap') => f('M5.1 2.7c-.1-.9.9-1.5 1.65-1l9.7 6.6c.8.55.5 1.8-.45 1.95l-3.9.62 2.3 4.3a1.2 1.2 0 0 1-.5 1.62l-.9.48a1.2 1.2 0 0 1-1.62-.5l-2.3-4.3-2.7 2.85c-.66.7-1.85.26-1.9-.7Z', c);
const speaker = f('M9.2 3.5v13c0 .9-1 1.35-1.7.8L4.2 14.3H2.9a1.5 1.5 0 0 1-1.5-1.5V7.2a1.5 1.5 0 0 1 1.5-1.5h1.3l3.3-3c.7-.55 1.7-.1 1.7.8Z');
const glass = (d: string) => o(8.6, 8.6, 6.8, 'behind') + l('m13.6 13.6 3.9 3.9') + g('m-pop', d);
const sun = (q: number, far: number) => o(10, 10, q) + g('behind m-turn', ...Array.from({ length: 8 }, (_, i) => { const [c, s] = [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]; return l(`M${(10 + c * (q + 2.4)).toFixed(2)} ${(10 + s * (q + 2.4)).toFixed(2)}L${(10 + c * far).toFixed(2)} ${(10 + s * far).toFixed(2)}`); }));
const board = r(3.2, 3.2, 13.6, 14.8, 3, 'behind') + r(6.6, 1.6, 6.8, 3.8, 1.7);
const gauge = l('M3.6 15.4a8 8 0 1 1 12.8 0', 'behind') + g('m-swing', l('m10 11.6 3.2-4.2')) + o(10, 11.8, 1.9);

const JOB: Record<string, string> = {
  'left-click': arrow(),
  'double-click': arrow() + g('behind', o(15.8, 3.2, 1.3), o(18.2, 6.4, 1.1)),
  'right-click': r(3, 2, 14, 16, 3.4, 'behind') + g('m-down', l('M6.4 6.3h7.2M6.4 10h7.2M6.4 13.7h4.4')),
  'middle-click': r(4, 1.5, 12, 17, 6, 'behind') + r(8.3, 4.3, 3.4, 6.4, 1.7, 'm-press'),
  back: disc + l('M11.3 6.4 7.8 10l3.5 3.6', 'm-left'),
  forward: disc + l('m8.7 6.4 3.5 3.6-3.5 3.6', 'm-right'),
  'mission-control': r(1.5, 3, 8, 6.2, 1.9, 'behind m-nw') + r(11, 3, 7.5, 6.2, 1.9, 'm-ne') + r(1.5, 10.8, 7.5, 6.2, 1.9, 'm-sw') + r(10.5, 10.8, 8, 6.2, 1.9, 'behind m-se'),
  'app-expose': r(4.2, 2.4, 11.6, 8, 2.4, 'behind m-up') + r(1.6, 9.6, 7.8, 7.8, 2.2, 'm-sw') + r(10.6, 9.6, 7.8, 7.8, 2.2, 'm-se'),
  'show-desktop': r(5.8, 4.6, 8.4, 10.8, 2.4, 'behind') + f('M1 6.4C1 5 2 4 3.2 4h.4v12h-.4A2.2 2.2 0 0 1 1 13.8Z', 'm-left') + f('M19 6.4C19 5 18 4 16.8 4h-.4v12h.4a2.2 2.2 0 0 0 2.2-2.2Z', 'm-right'),
  'space-left': r(1.6, 4.6, 7.6, 10.8, 2.4, 'm-left') + r(10.8, 4.6, 7.6, 10.8, 2.4, 'behind m-left'),
  'space-right': r(1.6, 4.6, 7.6, 10.8, 2.4, 'behind m-right') + r(10.8, 4.6, 7.6, 10.8, 2.4, 'm-right'),
  apps: g('m-pop', ...[0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => r(2.2 + x * 5.8, 2.2 + y * 5.8, 4, 4, 1.4, (x + y) % 2 ? 'behind' : '')))),
  'app-switcher': r(1.8, 5, 11, 11, 3.2, 'behind m-left') + r(8.2, 3.6, 10, 10, 3, 'm-right'),
  'notification-center': g('m-swing', f('M10 2a5.4 5.4 0 0 0-5.4 5.4c0 3.2-.9 4.7-1.7 5.7-.5.7 0 1.7.9 1.7h12.4c.9 0 1.4-1 .9-1.7-.8-1-1.7-2.5-1.7-5.7A5.4 5.4 0 0 0 10 2Z', 'behind'), l('M8.4 17.6h3.2')),
  spotlight: glass(''),
  find: sheet + o(9, 10.6, 2.7, 'm-pop ring') + l('m11.2 12.8 2 2'),
  'tile-left': frame + r(1.6, 3, 8.4, 14, 3.2, 'm-left'),
  'tile-right': frame + r(10, 3, 8.4, 14, 3.2, 'm-right'),
  'tile-fill': frame + r(4.4, 5.8, 11.2, 8.4, 1.9, 'm-grow'),
  'tile-center': frame + r(6.6, 6.2, 6.8, 7.6, 1.9, 'm-pop'),
  fullscreen: r(5.8, 5.8, 8.4, 8.4, 2.2, 'behind') + g('m-grow', l('M12.6 2.4h5v5M7.4 17.6h-5v-5')),
  minimize: frame + r(4.8, 12, 10.4, 2.6, 1.3, 'm-down'),
  'close-window': frame + g('m-pop', l('m7.6 7.6 4.8 4.8M12.4 7.6l-4.8 4.8')),
  'hide-app': l('M1.9 10S4.7 4.6 10 4.6 18.1 10 18.1 10 15.3 15.4 10 15.4 1.9 10 1.9 10Z', 'behind') + o(10, 10, 2.5) + l('m3.6 16.8 12.8-13.6'),
  'new-window': frame + g('m-pop', l('M10 6.8v6.4M6.8 10h6.4')),
  'quit-app': l('M6 4.6a7 7 0 1 0 8 0', 'behind') + l('M10 1.9v7', 'm-press'),
  'new-tab': tab + g('m-pop', l('M10 7.3v6M7 10.3h6')),
  'close-tab': tab + g('m-pop', l('m7.9 8.2 4.2 4.2M12.1 8.2l-4.2 4.2')),
  'reopen-tab': tab + l('M7.2 7.6 5 9.8l2.2 2.2M5.4 9.8h6.2a2.4 2.4 0 0 1 2.4 2.4v1', 'm-left'),
  'next-tab': tab + l('m8.7 7.2 3.1 3.2-3.1 3.2', 'm-right'),
  'previous-tab': tab + l('m11.3 7.2-3.1 3.2 3.1 3.2', 'm-left'),
  refresh: disc + g('m-turn', l('M13.7 10a3.7 3.7 0 1 1-1.3-2.8', '', 1.9), f('M13.9 4.7v3.6h-3.6Z')),
  home: l('M4.4 3h11.2', 'behind') + l('M10 17.2V7.4M5.9 11.2 10 7.1l4.1 4.1', 'm-up'),
  end: l('M4.4 17h11.2', 'behind') + l('M10 2.8v9.8M5.9 8.8l4.1 4.1 4.1-4.1', 'm-down'),
  'page-up': sheet + l('m7 11.4 2.6-2.6 2.6 2.6', 'm-up'),
  'page-down': sheet + l('m7 10.2 2.6 2.6 2.6-2.6', 'm-down'),
  copy: r(2, 2, 10.6, 12.2, 3, 'behind') + r(7.4, 5.8, 10.6, 12.2, 3, 'm-se'),
  paste: board + l('M7 10h6M7 13.6h4', 'm-down'),
  cut: g('m-pop', l('M5.6 6.6 16 14.8M5.6 13.4 16 5.2')) + g('behind ring2', o(4, 5, 2.4), o(4, 15, 2.4)),
  'paste-plain': board + l('M7.2 9h5.6M10 9v5.6', 'm-down'),
  undo: disc + l('M8.2 5.7 5.9 8l2.3 2.3M6.3 8h4.5a2.9 2.9 0 0 1 0 5.8H8.6', 'm-left', 1.9),
  redo: disc + l('M11.8 5.7 14.1 8l-2.3 2.3M13.7 8H9.2a2.9 2.9 0 0 0 0 5.8h2.2', 'm-right', 1.9),
  'select-all': l('M2.6 6.4V5a2.4 2.4 0 0 1 2.4-2.4h1.4M13.6 2.6H15A2.4 2.4 0 0 1 17.4 5v1.4M17.4 13.6V15a2.4 2.4 0 0 1-2.4 2.4h-1.4M6.4 17.4H5A2.4 2.4 0 0 1 2.6 15v-1.4', 'behind') + r(6, 6, 8, 8, 2, 'm-grow'),
  save: l('M3 12v2.6A2.4 2.4 0 0 0 5.4 17h9.2a2.4 2.4 0 0 0 2.4-2.4V12', 'behind') + l('M10 2.9v8.8M6.3 8.3 10 12l3.7-3.7', 'm-down'),
  new: sheet + g('m-pop', l('M9.6 9.2v5.2M7 11.8h5.2')),
  print: r(1.8, 6.2, 16.4, 8, 2.6, 'behind') + r(5.6, 1.8, 8.8, 4.4, 1.2) + r(5.6, 11.4, 8.8, 7, 1.4, 'm-down'),
  return: r(1.6, 2.6, 16.8, 14.8, 3.8, 'behind') + l('M13.8 6.8v2.6a1.6 1.6 0 0 1-1.6 1.6H6.6M8.8 8.7 6.4 11l2.4 2.3', 'm-left', 1.9),
  escape: r(1.6, 2.6, 16.8, 14.8, 3.8, 'behind') + g('m-press', l('m7 7 6 6M7 11.2V7h4.2', '', 1.9)),
  'look-up': f('M9.2 4.6C7.8 3.4 5.6 3 3.2 3c-.9 0-1.6.7-1.6 1.6v9.6c0 .8.7 1.5 1.5 1.5 2.3 0 4.6.3 6.1 1.7Z') + f('M10.8 4.6C12.2 3.4 14.4 3 16.8 3c.9 0 1.6.7 1.6 1.6v9.6c0 .8-.7 1.5-1.5 1.5-2.3 0-4.6.3-6.1 1.7Z', 'behind m-right'),
  emoji: disc + g('m-pop', o(7.2, 8.2, 1.25), o(12.8, 8.2, 1.25), l('M6.9 12c1.6 1.9 4.6 1.9 6.2 0', '', 1.8)),
  'play-pause': f('M2.2 4.6v10.8c0 1 1.1 1.6 1.9 1l7.1-5.4c.7-.5.7-1.5 0-2L4.1 3.6c-.8-.6-1.9 0-1.9 1Z', 'm-right') + g('behind', r(13, 3.6, 2.3, 12.8, 1.1), r(16.5, 3.6, 2.3, 12.8, 1.1)),
  'next-track': g('m-right', f('M1.6 5.4v9.2c0 .9 1 1.4 1.7.8L8.8 10.8c.5-.4.5-1.2 0-1.6L3.3 4.6c-.7-.6-1.7-.1-1.7.8Z', 'behind'), f('M8.9 5.4v9.2c0 .9 1 1.4 1.7.8l5.5-4.6c.5-.4.5-1.2 0-1.6l-5.5-4.6c-.7-.6-1.7-.1-1.7.8Z')) + r(17, 4.4, 2, 11.2, 1),
  'previous-track': g('m-left', f('M18.4 5.4v9.2c0 .9-1 1.4-1.7.8l-5.5-4.6c-.5-.4-.5-1.2 0-1.6l5.5-4.6c.7-.6 1.7-.1 1.7.8Z', 'behind'), f('M11.1 5.4v9.2c0 .9-1 1.4-1.7.8l-5.5-4.6c-.5-.4-.5-1.2 0-1.6l5.5-4.6c.7-.6 1.7-.1 1.7.8Z')) + r(1, 4.4, 2, 11.2, 1),
  'volume-up': speaker + g('m-wave', l('M12.2 7.4a3.7 3.7 0 0 1 0 5.2'), l('M14.7 4.7a7.5 7.5 0 0 1 0 10.6', 'behind')),
  'volume-down': speaker + g('m-wave', l('M12.2 7.4a3.7 3.7 0 0 1 0 5.2')),
  mute: speaker + g('behind m-pop', l('m12.8 7.6 4.8 4.8M17.6 7.6l-4.8 4.8')),
  'brightness-up': sun(3.6, 8.6),
  'brightness-down': sun(3, 6.6),
  'zoom-in': glass(l('M8.6 6v5.2M6 8.6h5.2')),
  'zoom-out': glass(l('M6 8.6h5.2')),
  'zoom-reset': glass(l('M7.5 7 8.9 6v5.2')),
  'screenshot-region': l('M2.6 6.6V5a2.4 2.4 0 0 1 2.4-2.4h1.6M13.4 2.6H15A2.4 2.4 0 0 1 17.4 5v1.6M17.4 13.4V15a2.4 2.4 0 0 1-2.4 2.4h-1.6M6.6 17.4H5A2.4 2.4 0 0 1 2.6 15v-1.6', 'behind') + l('M10 6.8v6.4M6.8 10h6.4', 'm-se'),
  'screenshot-screen': f('M7.4 2.8h5.2c.6 0 1.1.3 1.4.8l.8 1.4H16a2.6 2.6 0 0 1 2.6 2.6v7A2.6 2.6 0 0 1 16 17.2H4a2.6 2.6 0 0 1-2.6-2.6v-7A2.6 2.6 0 0 1 4 5h1.2l.8-1.4c.3-.5.8-.8 1.4-.8Z', 'behind') + o(10, 10.8, 3.3, 'm-pop'),
  screenshot: frame + o(10, 10, 3.3, 'm-pop'),
  'lock-screen': l('M6.2 8.4V6a3.8 3.8 0 0 1 7.6 0v2.4', 'behind m-press') + r(3.4, 8, 13.2, 10, 3),
  'display-sleep': g('m-swing', f('M8.2 2.2a.9.9 0 0 1 1 1.3A6.6 6.6 0 0 0 16.5 12a.9.9 0 0 1 1 1.3A8.3 8.3 0 1 1 8.2 2.2Z')),
  'quick-note': r(2.4, 2.4, 15.2, 15.2, 3.8, 'behind') + l('m7.2 12.9.5-2.5 5.3-5.3 2 2-5.3 5.3Z', 'm-se', 1.7),
  'input-source': disc + g('m-turn', l('M10 1.8c-5 4.8-5 11.6 0 16.4 5-4.8 5-11.6 0-16.4ZM2 10h16', '', 1.5)),
  finder: f('M1.6 6.4v-.8A2.6 2.6 0 0 1 4.2 3h2.9c.8 0 1.5.3 2 .9l1.2 1.5h5.5a2.6 2.6 0 0 1 2.6 2.6v.5Z', 'behind m-up') + r(1.6, 7.4, 16.8, 9.8, 2.6),
  terminal: frame + l('M5.6 7.6 8 10l-2.4 2.4M10.6 12.6h3.8', 'm-right'),
  calculator: r(3.2, 1.6, 13.6, 16.8, 3.4, 'behind') + r(5.8, 4.2, 8.4, 3.2, 1.2) + g('m-press', ...[0, 1, 2].flatMap((x) => [0, 1].map((y) => o(6.9 + x * 3.1, 11 + y * 3.4, 1.15)))),
  precise: o(10, 10, 6.2, 'behind ring') + g('m-pop', l('M10 1.8v4M10 14.2v4M1.8 10h4M14.2 10h4'), o(10, 10, 1.5)),
  'dpi-cycle': gauge,
  'wheel-mode-toggle': r(6.4, 2, 7.2, 16, 3.6, 'behind') + g('m-down', f('M6.4 7.2h7.2v2H6.4zM6.4 10.9h7.2v2H6.4z')) + l('M3.2 7.6 1.9 10l1.3 2.4M16.8 7.6 18.1 10l-1.3 2.4', '', 1.7),
  'show-battery': r(1.2, 5.4, 15.6, 9.2, 3, 'behind') + r(3.2, 7.4, 7.6, 5.2, 1.4, 'm-right') + r(17.6, 8.2, 1.6, 3.6, 0.8),
  'next-host': r(1.4, 3, 10.6, 8, 2.2, 'behind') + r(8, 8.2, 10.6, 8, 2.2, 'm-right'),
  nothing: l('M10 2.8a7.2 7.2 0 1 0 0 14.4 7.2 7.2 0 0 0 0-14.4Z', 'behind') + l('m5.3 14.7 9.4-9.4'),
  keys: r(1.6, 2.6, 16.8, 14.8, 3.8, 'behind') + g('m-press', l('M7.9 7.9h4.2v4.2H7.9ZM7.9 7.9V6.7a1.3 1.3 0 1 0-1.3 1.2ZM12.1 7.9h1.3a1.3 1.3 0 1 0-1.3-1.2ZM12.1 12.1v1.2a1.3 1.3 0 1 0 1.3-1.2ZM7.9 12.1H6.6a1.3 1.3 0 1 0 1.3 1.2Z', '', 1.3)),
  text: l('M3.2 5.8V4h9v1.8M7.7 4v11.8M5.9 15.8h3.6', '') + l('M15.9 3.6v12.8', 'behind m-press'),
  open: l('M9 3.4H5.4A2.6 2.6 0 0 0 2.8 6v8.6a2.6 2.6 0 0 0 2.6 2.6H14a2.6 2.6 0 0 0 2.6-2.6V11', 'behind') + l('M12 2.8h5.2V8M16.8 3.2l-7.4 7.4', 'm-ne'),
  shortcut: r(1.8, 6.4, 11.4, 11.4, 3.2, 'behind m-sw') + r(6.8, 2.2, 11.4, 11.4, 3.2, 'm-ne'),
  command: frame + l('m5.8 7.4 2.7 2.6-2.7 2.6M10.8 12.8h3.6', 'm-right'),
  several: l('M3.4 6.4c1.6 7.4 11.6 7.4 13.2 0', 'behind', 1.6) + o(3.3, 6.2, 2.4, 'm-left') + o(10, 12.1, 2.7, 'm-pop') + o(16.7, 6.2, 2.4, 'm-right'),
  wait: disc + l('M10 5.6V10l2.9 1.9', 'm-turn', 1.9),
  'present-all-windows': r(1.6, 2.6, 7.6, 6.6, 1.9, 'm-nw') + r(10.8, 2.6, 7.6, 6.6, 1.9, 'behind m-ne') + r(1.6, 10.8, 7.6, 6.6, 1.9, 'behind m-sw') + r(10.8, 10.8, 7.6, 6.6, 1.9, 'm-se'),
  'desktop-grid': r(1.6, 2.6, 16.8, 14.8, 3, 'behind') + g('m-pop', l('M10 3.4v13.2M2.4 10h15.2', '', 1.5)),
  'workspace-up': r(4.6, 1.6, 10.8, 7.6, 2.4, 'm-up') + r(4.6, 10.8, 10.8, 7.6, 2.4, 'behind m-up'),
  'workspace-down': r(4.6, 1.6, 10.8, 7.6, 2.4, 'behind m-down') + r(4.6, 10.8, 10.8, 7.6, 2.4, 'm-down'),
  delete: f('M7.2 4h8.6a2.8 2.8 0 0 1 2.8 2.8v6.4a2.8 2.8 0 0 1-2.8 2.8H7.2c-.8 0-1.5-.3-2-.9L1.6 11.2a1.8 1.8 0 0 1 0-2.4l3.6-3.9c.5-.6 1.2-.9 2-.9Z', 'behind') + g('m-pop', l('m9.4 7.7 4.6 4.6M14 7.7l-4.6 4.6')),
  'toggle-floating': frame + r(8.6, 5.4, 7.4, 6.4, 1.8, 'm-ne'),
  'window-previous-desktop': r(8.6, 4, 9.8, 12, 2.6, 'behind') + l('M12.6 10H2.4M5.6 6.8 2.4 10l3.2 3.2', 'm-left'),
  'window-next-desktop': r(1.6, 4, 9.8, 12, 2.6, 'behind') + l('M7.4 10h10.2M14.4 6.8l3.2 3.2-3.2 3.2', 'm-right'),
  'stop-media': r(4.4, 4.4, 11.2, 11.2, 3, 'm-pop'),
  'mic-mute': r(6.8, 1.6, 6.4, 10.8, 3.2, 'behind') + l('M4 9.8a6 6 0 0 0 12 0M10 16v2.2', 'behind') + l('m3.4 3 13.2 13.2', 'm-pop'),
  'clipboard-history': board + l('M10 9v3.2l2.2 1.4', 'm-turn'),
  'night-light': sun(2.8, 0) + g('m-swing', f('M8.2 2.2a.9.9 0 0 1 1 1.3A6.6 6.6 0 0 0 16.5 12a.9.9 0 0 1 1 1.3A8.3 8.3 0 1 1 8.2 2.2Z', 'behind')),
  'do-not-disturb': disc + l('M6.4 10h7.2', 'm-pop'),
  'scroll-up': r(7.2, 8.2, 5.6, 9.6, 2.6, 'behind') + l('M6.6 5.2 10 2.2l3.4 3', 'm-up'),
  'scroll-down': r(7.2, 2.2, 5.6, 9.6, 2.6, 'behind') + l('M6.6 14.8 10 17.8l3.4-3', 'm-down'),
  'scroll-left': r(8.2, 7.2, 9.6, 5.6, 2.6, 'behind') + l('M5.2 6.6 2.2 10l3 3.4', 'm-left'),
  'scroll-right': r(2.2, 7.2, 9.6, 5.6, 2.6, 'behind') + l('M14.8 6.6 17.8 10l-3 3.4', 'm-right'),
  'dpi-up': l('M3.6 15.4a8 8 0 1 1 12.8 0', 'behind') + g('m-swing', l('m10 11.8 4.7-1.9')) + o(10, 11.8, 1.9),
  'dpi-down': l('M3.6 15.4a8 8 0 1 1 12.8 0', 'behind') + g('m-swing', l('M10 11.8 5.3 9.9')) + o(10, 11.8, 1.9),
  'smartshift-toggle': r(2.4, 2, 7.2, 16, 3.6, 'behind') + f('M15.7 2.6 11 10.2h3.2l-.9 7 4.9-8h-3.3Z', 'm-pop'),
  'smooth-scroll-toggle': l('M2.4 6.2c2.5-2.4 5-2.4 7.6 0s5.1 2.4 7.6 0', 'behind') + l('M2.4 13.4c2.5-2.4 5-2.4 7.6 0s5.1 2.4 7.6 0', 'm-right'),
  'scroll-direction-toggle': l('M6.4 16.2V4.2M3.2 7.4l3.2-3.2 3.2 3.2', 'm-up') + l('M13.6 3.8v12M10.4 12.6l3.2 3.2 3.2-3.2', 'behind m-down'),
  host: r(1.6, 3.2, 16.8, 11.4, 2.8, 'behind') + l('M6.6 17.6h6.8') + g('m-pop', l('M7.4 8.9h5.2M10.4 6.7l2.2 2.2-2.2 2.2', '', 1.7)),
  'mouse-master': r(4, 1.5, 12, 17, 6, 'behind') + o(10, 9, 2.6, 'm-pop'),
  page: sheet + l('M9.6 8.4v6.4M7.8 10 9.6 8.2l1.8 1.8M7.8 13.2 9.6 15l1.8-1.8', 'm-down', 1.6),
  // both ways
  'dial-side': r(7, 8.4, 6, 3.2, 1.6, 'behind') + f('M6.3 5.6v8.8c0 .9-1 1.35-1.7.77L.95 10.9a1.18 1.18 0 0 1 0-1.8L4.6 4.83c.7-.58 1.7-.13 1.7.77Z', 'm-left') + f('M13.7 5.6v8.8c0 .9 1 1.35 1.7.77l3.65-4.27c.56-.47.56-1.33 0-1.8L15.4 4.83c-.7-.58-1.7-.13-1.7.77Z', 'm-right'),
  'dial-scroll': r(7.2, 7, 5.6, 6, 2.2, 'behind') + g('m-down', l('M6.9 4.5 10 1.8l3.1 2.7M6.9 15.5l3.1 2.7 3.1-2.7')),
};
/** What the window itself can be told. */
Object.assign(JOB, {
  starts: l('M6 4.6a7 7 0 1 0 8 0', 'behind') + l('M10 1.9v7', 'm-press'),
  bar: frame + r(1.6, 3, 16.8, 4.6, 2.3, 'm-down'),
  low: r(1.2, 5.4, 15.6, 9.2, 3, 'behind') + r(3.2, 7.4, 3, 5.2, 1.3, 'm-pop') + r(17.6, 8.2, 1.6, 3.6, 0.8),
  heard: speaker + g('m-wave', l('M12.2 7.4a3.7 3.7 0 0 1 0 5.2')),
  light: sun(3.6, 8.6),
  newer: disc + l('M10 13.6V6.6M6.9 9.5 10 6.4l3.1 3.1', 'm-up'),
  meet: r(6, 3, 8, 14, 4, 'm-right') + l('M3.4 7.2 1.6 10l1.8 2.8M16.6 7.2 18.4 10l-1.8 2.8', 'behind', 1.8),
});
const SAME: Record<string, string> = { dpi: 'dpi-cycle', kept: 'shortcut', 'dial-steps': 'zoom-in', 'dial-native': 'dial-side', 'dial-two': 'dial-side',  'dial-volume': 'volume-up', 'dial-brightness': 'brightness-up', 'dial-tracks': 'next-track', 'dial-zoom': 'zoom-in', 'dial-tabs': 'next-tab', 'dial-spaces': 'space-right', 'dial-undo': 'undo' };
/** The sign of a job. */
export const job = (id: string | undefined, size = 20) => {
  const k = (id ?? 'nothing').split('|')[0];
  return S(JOB[SAME[k] ?? k] ?? JOB.nothing, size);
};

const mini = (d: string, w = 1.5) => `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON = {
  find: mini('<circle cx="7" cy="7" r="4.4"/><path d="m10.4 10.4 3 3"/>'),
  back: mini('<path d="M9.8 3.6 5.4 8l4.4 4.4"/>', 1.7),
  more: mini('<path d="M5.2 6.3 8 3.5l2.8 2.8M5.2 9.7 8 12.5l2.8-2.8"/>'),
  plus: mini('<path d="M8 3.5v9M3.5 8h9"/>'),
  close: mini('<path d="m4.4 4.4 7.2 7.2M11.6 4.4l-7.2 7.2"/>'),
  undo: mini('<path d="M5.8 3.2 2.9 6.1l2.9 2.9M3.3 6.1h6.2a3.5 3.5 0 0 1 0 7H7"/>'),
  bolt: mini('<path d="M8.9 1.9 3.8 9h3.9l-.6 5.1L12.2 7H8.3Z" fill="currentColor" stroke-width="1"/>'),
  right: mini('<path d="M6.2 3.6 10.6 8l-4.4 4.4"/>', 1.7),
  dots: mini('<path d="M3.6 8h.01M8 8h.01M12.4 8h.01"/>', 2.4),
  pen: mini('<path d="m9.7 3.9 2.4 2.4M3.4 12.6l.6-2.6 6.4-6.4a1.7 1.7 0 0 1 2.4 2.4L6.4 12.4Z"/>', 1.4),
  power: mini('<path d="M5 4.2a5 5 0 1 0 6 0M8 2.2v5.2"/>'),
  trash: mini('<path d="M3 4.6h10M6.2 4.4V3.2h3.6v1.2M4.4 4.8l.5 7.4c0 .5.5 1 1 1h4.2c.6 0 1-.5 1-1l.5-7.4"/>', 1.4),
  /** Held, and moved to all four sides. */
  moves: mini('<path d="M8 1.9v2.6M8 11.5v2.6M1.9 8h2.6M11.5 8h2.6"/><circle cx="8" cy="8" r="1.7" fill="currentColor" stroke="none"/>', 1.6),
  all: S(`<g>${[0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => o(4 + x * 6, 4 + y * 6, 2.2, x === 1 && y === 1 ? '' : 'behind'))).join('')}</g>`, 18),
  buttons: S(r(4, 1.5, 12, 17, 6, 'behind') + f('M9.2 1.55v7H4V7.5a6 6 0 0 1 5.2-5.95Z'), 18),
  wheel: S(r(7.2, 6.6, 5.6, 6.8, 2.6) + l('M6.9 4.3 10 1.6l3.1 2.7M6.9 15.7l3.1 2.7 3.1-2.7', 'behind'), 18),
  pointer: S(arrow(''), 18),
  settings: S('<path class="behind" d="M8.7 1.9h2.6l.5 2.2c.5.17.98.37 1.42.62l1.93-1.2 1.85 1.85-1.2 1.93c.25.44.45.92.62 1.42l2.2.5v2.6l-2.2.5c-.17.5-.37.98-.62 1.42l1.2 1.93-1.85 1.85-1.93-1.2c-.44.25-.92.45-1.42.62l-.5 2.2H8.7l-.5-2.2a7 7 0 0 1-1.42-.62l-1.93 1.2L3 15.7l1.2-1.93a7 7 0 0 1-.62-1.42l-2.2-.5V9.2l2.2-.5c.17-.5.37-.98.62-1.42L3 5.35 4.85 3.5l1.93 1.2c.44-.25.92-.45 1.42-.62Z"/><circle cx="10" cy="10.5" r="3"/>', 18),
};
/** What the hand does. */
const hand = (d: string) => S(r(6, 3, 8, 14, 4, 'behind') + d, 20);
export const WAY: Record<string, string> = {
  press: hand(o(10, 10, 2.9, 'm-press')),
  hold: hand(o(10, 10, 2.9) + `<circle cx="10" cy="10" r="6" ${pen(1.6)} class="m-pop"/>`),
  up: S(r(6, 6, 8, 12, 4, 'behind m-up') + l('M6.9 4.3 10 1.5l3.1 2.8', 'm-up')),
  down: S(r(6, 2, 8, 12, 4, 'behind m-down') + l('M6.9 15.7 10 18.5l3.1-2.8', 'm-down')),
  left: S(r(8, 4, 8, 12, 4, 'behind m-left') + l('M4.3 6.9 1.5 10l2.8 3.1', 'm-left')),
  right: S(r(4, 4, 8, 12, 4, 'behind m-right') + l('M15.7 6.9 18.5 10l-2.8 3.1', 'm-right')),
  roll: hand(r(8.4, 5.6, 3.2, 6, 1.6, 'm-down') + l('M2.6 7.6 1.2 10l1.4 2.4M17.4 7.6l1.4 2.4-1.4 2.4', '', 1.7)),
};
/** All the signs there are, for whoever draws them himself. */
export const signs = (): Record<string, string> => Object.fromEntries(Object.keys(JOB).map((k) => [k, S(JOB[k])]));
