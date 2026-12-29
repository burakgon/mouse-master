// What the agent calls an action, and what it is called here: one short id, that can be compared, looked for and written into a
// line. What does not fit into a word stands behind it, so that nothing gets lost on the way there and back.
import type { Action, Button, Keys, Step } from '../../../contract/types';
import { ACT, inRow, SEP, stepsOf } from './acts';

const CLICKS: Record<string, Button> = { 'left-click': 'left', 'right-click': 'right', 'middle-click': 'middle' };
const clicks = (b: Button) => Object.keys(CLICKS).find((id) => CLICKS[id] === b);
/** Nobody here knows it, but it stays as it is. */
const kept = (what: Action | Step, name: string) => `kept|${name}${SEP}${JSON.stringify(what)}`;
/** Nothing: it does what it has always done. */
export function jobOf(a?: Action): string | undefined {
  switch (a?.type) {
    case undefined: case 'default': return undefined;
    case 'none': return 'nothing';
    case 'builtin': return ACT.has(a.id) ? a.id : kept(a, a.id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()));
    case 'mouse': return clicks(a.button) ?? kept(a, a.button === 'back' ? 'Button 4' : 'Button 5');
    case 'keys': return keysId(a);
    case 'macro': return inRow(a.steps.map(stepId));
    case 'command': return `command|${a.command}`;
    case 'open': return openId(a.target);
    case 'shortcut': return `shortcut|${a.name}`;
    case 'text': return `text|${a.text}`;
    case 'set-dpi': return `dpi|${a.dpi}`;
    case 'shift-dpi': return 'precise';
    case 'switch-host': return `host|${a.host + 1}`;
    case 'gestures': return jobOf(a.click);
    default: return kept(a as Action, 'Something of your own');
  }
}
export const openId = (target: string) => `open|${target}`;
export const keysId = ({ keyCode, modifiers, keys, display }: Keys) => `keys|${display || 'Keys'}${SEP}${JSON.stringify({ keyCode, modifiers, keys, display })}`;
function stepId(s: Step): string {
  switch (s.step) {
    case 'delay': return `wait|${s.ms}`;
    case 'click': return clicks(s.button) ?? kept(s, s.button === 'back' ? 'Button 4' : 'Button 5');
    case 'builtin': return ACT.has(s.id) ? s.id : kept(s, s.id);
    case 'keys': return keysId(s);
    case 'command': return `command|${s.command}`;
    case 'open': return openId(s.target);
    case 'shortcut': return `shortcut|${s.name}`;
    case 'text': return `text|${s.text}`;
    case 'switch-host': return `host|${s.host + 1}`;
    default: return kept(s, 'Something of your own');
  }
}
const cut = (id: string): [name: string, shown: string, meant: string] => {
  const i = id.indexOf('|');
  if (i < 0) return [id, '', ''];
  const [a, ...b] = id.slice(i + 1).split(SEP);
  return [id.slice(0, i), a, b.join(SEP)];
};
/** `slow`: what “Slow pointer” goes down to. */
export function actionOf(id: string | undefined, slow = 400): Action {
  if (!id) return { type: 'default' };
  const [name, own, meant] = cut(id);
  switch (name) {
    case 'nothing': return { type: 'none' };
    case 'keys': return { type: 'keys', ...(JSON.parse(meant) as Keys) };
    case 'several': return { type: 'macro', steps: stepsOf(id).map(stepOf) };
    case 'command': return { type: 'command', command: own };
    case 'open': return { type: 'open', target: meant || own };
    case 'shortcut': return { type: 'shortcut', name: own };
    case 'text': return { type: 'text', text: own };
    case 'dpi': return { type: 'set-dpi', dpi: +own };
    case 'precise': return { type: 'shift-dpi', dpi: slow };
    case 'host': return { type: 'switch-host', host: +own - 1 };
    case 'kept': return JSON.parse(meant) as Action;
    default: return name in CLICKS ? { type: 'mouse', button: CLICKS[name] } : { type: 'builtin', id: name };
  }
}
function stepOf(id: string): Step {
  const [name, own, meant] = cut(id);
  switch (name) {
    case 'wait': return { step: 'delay', ms: +own || 200 };
    case 'keys': return { step: 'keys', ...(JSON.parse(meant) as Keys) };
    case 'command': return { step: 'command', command: own };
    case 'open': return { step: 'open', target: meant || own };
    case 'shortcut': return { step: 'shortcut', name: own };
    case 'text': return { step: 'text', text: own };
    case 'host': return { step: 'switch-host', host: +own - 1 };
    case 'kept': return JSON.parse(meant) as Step;
    default: return name in CLICKS ? { step: 'click', button: CLICKS[name] } : { step: 'builtin', id: name };
  }
}
