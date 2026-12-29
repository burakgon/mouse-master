# One language

The window is one and the same on a Mac and on Linux (`ui/`). Behind it works something of the computer's own: an agent in
Swift on a Mac (`mac/`), a service in Rust on Linux (`linux/`). They own the mice, keep the settings and do what a button is
told to do. This folder is the language they all speak. `types.ts` has every word of it, `actions.json` everything a button
can do, `examples/` a state of each kind. Tests on all three sides read these files, so nobody can change a word alone.

## How it travels

| | From the window to its host | From the host to the agent |
| --- | --- | --- |
| Mac | `webkit.messageHandlers.mm.postMessage(request)`, answers with a promise | JSON, one message a line, on `agent.sock` |
| Linux | `__TAURI_INTERNALS__.invoke('say', { request })`, answers with a promise | `Say(s request) → s reply` and the signal `Said(s message)` on D-Bus |

The host is the native program that has the window. It hands every request on to the agent and gives back the reply, except
for the few that are its own (`HostRequest` in `types.ts`): files, links, other apps, the window itself. What comes without
being asked for is pushed: the host calls `window.__mm(message)` with it.

## Rules

- **The agent owns the settings.** The window never keeps any of its own. It shows the last `state`, changes the
  `DeviceConfig` in it and sends that back whole. What it doesn't know in there it leaves as it is.
- **Nothing is changed that nobody has touched.** A setting that isn't there means: as the mouse has it.
- **Whatever can't be done isn't offered.** `capabilities` and `controls` say what this mouse can do with this system, and
  `actions` what works on this desktop. The window hides the rest.
- **An unknown field is ignored, a missing one is as if it were off.** So an older agent and a newer window get along for the
  moment that an update takes.
- After every change, whoever made it, the agent pushes the `state` again. Several within a moment may go together.
- `button`, `gesture` and `motion` only come while somebody listens (`hello` with `flag: true`). Every button of the mouse is
  told, also those that nothing is set for, and also `left` and `right` where that costs nothing.
