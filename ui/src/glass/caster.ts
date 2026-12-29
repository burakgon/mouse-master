// Works out bodies beside the window.
import { cast } from './cast';
import { shapeOf } from './shapes';

onmessage = (e: MessageEvent<string>) => {
  const c = cast(shapeOf(e.data));
  postMessage({ key: e.data, cast: c }, { transfer: [c.pos.buffer, c.nor.buffer, c.marks.buffer, c.rim.buffer] as ArrayBuffer[] });
};
