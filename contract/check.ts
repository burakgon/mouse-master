// The examples keep to the types: `npm run check` in ui/ reads this file along.
import type { AgentState } from './types';
import linux from './examples/linux.json';
import mac from './examples/mac.json';

/** Out of a file every word is only some text: whoever says `usb` there means one of the three. */
type Loose<T> = T extends string ? string : T extends readonly (infer X)[] ? Loose<X>[] : T extends object ? { [K in keyof T]: Loose<T[K]> } : T;
export const examples: Record<'mac' | 'linux', Loose<AgentState>> = { mac, linux };
