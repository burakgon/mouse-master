// The one line to what is outside of this page: the program that has the window, and behind it the one that has the mice. What
// they say to each other is written down in contract/. In a plain browser there is nobody, so an example answers instead.
import type { HostRequest, Message, Reply, Request } from '../../contract/types';

type Ask = Request | HostRequest;
interface Outside {
  __mm?: (m: Message) => void;
  webkit?: { messageHandlers?: { mm?: { postMessage(r: Ask): Promise<Reply> } } };
  __TAURI_INTERNALS__?: { invoke(cmd: 'say', args: { request: Ask }): Promise<Reply> };
}
const out = window as unknown as Outside;
const mac = out.webkit?.messageHandlers?.mm;
const linux = out.__TAURI_INTERNALS__;
/** Nobody has a mouse here: it is only shown how it would be. */
export const demo = !mac && !linux;

const ears = new Set<(m: Message) => void>();
/** What comes without being asked for. */
export const hear = (f: (m: Message) => void) => (ears.add(f), () => void ears.delete(f));
export const tell = (m: Message) => ears.forEach((f) => f(m));
out.__mm = tell;

const example = demo ? import('./data/demo').then((d) => d.begin(tell)) : null;
/** Asks for something. It never throws: whatever goes wrong is said in the answer. */
export async function say(request: Ask): Promise<Reply> {
  // Only what can be written down goes out: something that is nothing isn't there.
  request = JSON.parse(JSON.stringify(request)) as Ask;
  try {
    return mac ? await mac.postMessage(request) : linux ? await linux.invoke('say', { request }) : (await example!)(request);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
