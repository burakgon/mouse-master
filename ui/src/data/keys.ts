// The keys, by where they are on the board: what the browser calls them, a Mac, and Linux. So a shortcut means the same keys
// on every layout, and only what is written on them is asked of the browser.
import type { Keys } from '../../../contract/types';
import type { Os } from './acts';

const ALL = `KeyA 0 A|KeyS 1 S|KeyD 2 D|KeyF 3 F|KeyH 4 H|KeyG 5 G|KeyZ 6 Z|KeyX 7 X|KeyC 8 C|KeyV 9 V|IntlBackslash 10 102ND|KeyB 11 B|KeyQ 12 Q|KeyW 13 W|KeyE 14 E|KeyR 15 R|KeyY 16 Y|KeyT 17 T
Digit1 18 1|Digit2 19 2|Digit3 20 3|Digit4 21 4|Digit6 22 6|Digit5 23 5|Equal 24 EQUAL|Digit9 25 9|Digit7 26 7|Minus 27 MINUS|Digit8 28 8|Digit0 29 0|BracketRight 30 RIGHTBRACE|KeyO 31 O|KeyU 32 U|BracketLeft 33 LEFTBRACE|KeyI 34 I|KeyP 35 P
Enter 36 ENTER|KeyL 37 L|KeyJ 38 J|Quote 39 APOSTROPHE|KeyK 40 K|Semicolon 41 SEMICOLON|Backslash 42 BACKSLASH|Comma 43 COMMA|Slash 44 SLASH|KeyN 45 N|KeyM 46 M|Period 47 DOT|Tab 48 TAB|Space 49 SPACE|Backquote 50 GRAVE|Backspace 51 BACKSPACE|Escape 53 ESC
NumpadDecimal 65 KPDOT|NumpadMultiply 67 KPASTERISK|NumpadAdd 69 KPPLUS|NumLock 71 NUMLOCK|NumpadDivide 75 KPSLASH|NumpadEnter 76 KPENTER|NumpadSubtract 78 KPMINUS|NumpadEqual 81 KPEQUAL|Numpad0 82 KP0|Numpad1 83 KP1|Numpad2 84 KP2|Numpad3 85 KP3|Numpad4 86 KP4|Numpad5 87 KP5|Numpad6 88 KP6|Numpad7 89 KP7|Numpad8 91 KP8|Numpad9 92 KP9
F5 96 F5|F6 97 F6|F7 98 F7|F3 99 F3|F8 100 F8|F9 101 F9|F11 103 F11|F13 105 F13|F16 106 F16|F14 107 F14|F10 109 F10|F12 111 F12|F15 113 F15|Insert 114 INSERT|Home 115 HOME|PageUp 116 PAGEUP|Delete 117 DELETE|F4 118 F4|End 119 END|F2 120 F2|PageDown 121 PAGEDOWN|F1 122 F1|ArrowLeft 123 LEFT|ArrowRight 124 RIGHT|ArrowDown 125 DOWN|ArrowUp 126 UP
F17 64 F17|F18 79 F18|F19 80 F19|F20 90 F20|PrintScreen - SYSRQ|Pause - PAUSE|ScrollLock - SCROLLLOCK|ContextMenu - COMPOSE|F21 - F21|F22 - F22|F23 - F23|F24 - F24`;
const TABLE = new Map(ALL.split(/[|\n]/).map((x) => { const [code, mac, key] = x.split(' '); return [code, { mac: mac === '-' ? undefined : +mac, key: `KEY_${key}` }] as const; }));
const SIGNS: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
const MAC: Record<string, string> = { ...SIGNS, Enter: '↩', NumpadEnter: '⌤', Escape: '⎋', Backspace: '⌫', Delete: '⌦', Tab: '⇥', Space: 'Space', Home: '↖', End: '↘', PageUp: '⇞', PageDown: '⇟' };
const LINUX: Record<string, string> = { ...SIGNS, Escape: 'Esc', NumpadEnter: 'Enter', Delete: 'Del', PageUp: 'PgUp', PageDown: 'PgDn', PrintScreen: 'Print', ContextMenu: 'Menu' };
/** A key that is only held while another one is pressed. */
const HELD = [['ctrlKey', 'control', '⌃', 'KEY_LEFTCTRL', 'Ctrl'], ['altKey', 'option', '⌥', 'KEY_LEFTALT', 'Alt'], ['shiftKey', 'shift', '⇧', 'KEY_LEFTSHIFT', 'Shift'], ['metaKey', 'command', '⌘', 'KEY_LEFTMETA', 'Super']] as const;
const label = (e: KeyboardEvent, os: Os) => {
  const own = (os === 'mac' ? MAC : LINUX)[e.code];
  if (own) return own;
  // With ⌥ or ⇧ the browser says what would be written, and not what is on the key.
  const plain = /^(Key|Digit)(.)$/.exec(e.code)?.[2];
  return (e.altKey || e.shiftKey) && plain && !/^\p{L}$/u.test(e.key) ? plain : e.key.length === 1 ? e.key.toUpperCase() : e.key;
};
/** What was pressed, or null as long as it is only ⌘ and the like, or a key that nobody could press again. */
export function keysOf(e: KeyboardEvent, os: Os): Keys | null {
  const key = TABLE.get(e.code);
  if (!key || (os === 'mac' && key.mac === undefined)) return null;
  const held = HELD.filter(([is]) => e[is]);
  return os === 'mac'
    ? { keyCode: key.mac, modifiers: held.map((x) => x[1]), display: held.map((x) => x[2]).join('') + label(e, os) }
    : { keys: [...held.map((x) => x[3]), key.key], display: [...held.map((x) => x[4]), label(e, os)].join('+') };
}
