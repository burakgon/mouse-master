// Every word that the window and what works behind it say to each other. See README.md.

// What there is ------------------------------------------------------------------------------------------------------------------------
export interface AgentState {
  agentVersion: string;
  os?: 'mac' | 'linux';
  /** Linux: `kde`, `gnome`, `hyprland`, `sway` or `other`. */
  desktop?: string;
  devices: Device[];
  config: Config;
  permissions: Permissions;
  /** The app in front. */
  activeApp?: { bundleID: string; name: string } | null;
  /** Linux: `false` where the desktop doesn't tell anybody which app is in front, such as GNOME on Wayland. */
  followsApps?: boolean;
  /** Others that take the mouse over as well, such as Logi Options+ or Solaar. */
  conflicts: { id: string; name: string; pid?: number }[];
  /** What the system says about the direction of scrolling. Not there where nobody can know it. */
  systemNaturalScrolling?: boolean;
  /** Not there if this copy can't replace itself. */
  update?: Update | null;
  /** The version that was here before, for as long as nobody has looked at what is new since. */
  news?: string | null;
  /** The ids in actions.json that work here, and `text` where it can type. Not there: all that this system has. */
  actions?: string[];
  /** It opens at login. The host puts that in on a Mac. */
  start?: boolean;
}
export interface Permissions {
  /** It may hear the mouse, and press keys. */
  hear?: boolean;
  press?: boolean;
  // Those of a Mac, as `mmctl` and 1.1 know them.
  accessibility?: boolean;
  inputMonitoringNeeded?: boolean;
  inputMonitoring?: boolean;
}
export interface Update {
  /** `ready`: it is here and checked, and takes over with the next start, or when it is asked to. */
  phase: 'idle' | 'checking' | 'downloading' | 'ready' | 'installing';
  available: boolean;
  latestVersion?: string | null;
  notes?: string | null;
  pageURL?: string | null;
  /** How much of it is here, from 0 to 1. */
  progress?: number;
  /** In a sentence for people. */
  error?: string | null;
  /** In milliseconds since 1970. */
  checkedAt?: number | null;
}

// A mouse ------------------------------------------------------------------------------------------------------------------------------
export interface Device {
  /** The same over every connection, and at every start. */
  id: string;
  /** What the mouse says itself. */
  name: string;
  maker?: string;
  /** `mouse`, `trackball`; a `keyboard` isn't shown. */
  kind: string;
  /** It speaks no language of its own: the system passes on what it does, and that is where Mouse Master takes it up. */
  plain?: boolean;
  online: boolean;
  busy?: boolean;
  connection: { transport: 'bluetooth' | 'usb' | 'receiver'; receiverName?: string | null };
  battery?: { percent?: number | null; charging: boolean; full?: boolean } | null;
  firmware?: { kind: number; name: string; version: string }[];
  capabilities: Capabilities;
  /** How it is now. */
  state: HardwareState;
  /** Every button that something can be set for. `left` never is. */
  controls: Control[];
  activeProfile?: string | null;
  error?: string | null;
}
export interface Control {
  /**
   * `right`, `middle`, `back`, `forward`, `gesture`, `mode-shift`, `dpi`, `haptic-panel`, `scroll-left`, `scroll-right`;
   * `button-6` and up for whatever more a plain mouse has, once it was pressed for the first time; `cid-01a0` for what
   * only Logitech knows.
   */
  key: string;
  name: string;
  role?: string;
  /** Holding it and moving can mean something. */
  gestures: boolean;
}
export interface Capabilities {
  /** The mouse itself is faster or slower. `values`: only these. */
  dpi?: { min: number; max: number; step?: number | null; values?: number[] | null; defaultValue: number } | null;
  /** The system makes more or less of what the mouse says. */
  pointerSpeed?: boolean;
  /** In times a second. */
  reportRates?: number[];
  /** It has a memory of its own, and can be told to leave it aside. */
  onboard?: boolean;
  smartShift?: boolean;
  smartShiftTorque?: boolean;
  smartShiftDefaultThreshold?: number | null;
  smoothScroll?: boolean;
  scrollSpeed?: boolean;
  scrollAcceleration?: boolean;
  /** Natural, classic, or as the system has it. */
  scrollDirection?: boolean;
  /** Only the other way round than the system has it. */
  invertScroll?: boolean;
  thumbwheel?: boolean;
  thumbwheelTap?: boolean;
  thumbwheelTouch?: boolean;
  hosts?: number | null;
  hostNamesWritable?: boolean;
  haptics?: boolean;
  /** The names of the taps it knows, in the order in which they are offered: `sharp`, `damp`, … */
  waveforms?: string[];
  gestures?: boolean;
  battery?: boolean;
}
export interface HardwareState {
  dpi?: number | null;
  wheelMode?: 'ratchet' | 'free-spin' | null;
  smartShiftThreshold?: number | null;
  smartShiftTorque?: number | null;
  smoothScrolling?: boolean;
  haptics?: boolean | null;
  hapticsLevel?: number | null;
  reportRate?: number | null;
  currentHost?: number | null;
  hosts?: { index: number; paired: boolean; name: string; current: boolean }[];
}

// How everything is set ----------------------------------------------------------------------------------------------------------------
export interface Config {
  version: number;
  general: General;
  devices: Record<string, DeviceConfig>;
}
export interface General {
  /** The menu bar on a Mac, the tray on Linux. */
  showMenuBarIcon?: boolean;
  showBatteryInMenuBar?: boolean;
  /** What changes is shown on the screen for a moment. */
  osd?: boolean;
  /** It says when a battery is low. */
  notifications?: boolean;
  lowBatteryPercent?: number;
  appProfiles?: boolean;
  /** Every mouse is as it came for now. */
  paused?: boolean;
  /** It looks for newer versions, fetches them, and puts them in place while the window is closed. */
  checkForUpdates?: boolean;
  /** The window makes sounds. */
  sounds?: boolean;
}
export interface DeviceConfig {
  /** The last name the mouse has said itself. The agent writes it. */
  name?: string;
  /** What its owner calls it: that name is shown wherever a mouse is named. */
  title?: string;
  /** What its owner says it looks like: `racer`, `office`, `master` or `upright`. Only for the window. */
  look?: string;
  settings: DeviceSettings;
  bindings: Bindings;
  profiles: AppProfile[];
}
export interface DeviceSettings {
  dpi?: number;
  dpiPresets?: number[];
  /** What “Slow pointer” goes down to. The window writes it into the buttons, the agent only keeps it. */
  slowDpi?: number;
  /** Where the mouse itself knows only one speed: 1 is as it came, 0.1 to 3. */
  pointerSpeed?: number;
  /** In times a second. */
  reportRate?: number;
  /** What is set here counts, and not the memory of the mouse. */
  hostMode?: boolean;
  wheelMode?: 'ratchet' | 'free-spin';
  smartShift?: boolean;
  /** 1 (at a light push) to 50 (hardly ever). */
  smartShiftThreshold?: number;
  /** In percent. */
  smartShiftTorque?: number;
  smoothScroll?: boolean;
  scrollDirection?: 'natural' | 'standard';
  invertScroll?: boolean;
  /** 1 is as it came. */
  scrollSpeed?: number;
  /** 0 (none) to 2. */
  scrollAcceleration?: number;
  thumbwheelInvert?: boolean;
  haptics?: boolean;
  /** 0 to 100. */
  hapticsLevel?: number;
}
export interface Bindings {
  buttons: Record<string, Action>;
  thumbwheel?: Thumbwheel;
  thumbwheelTap?: Action;
}
/** What is different while an app is in front. */
export interface AppProfile {
  id: string;
  name: string;
  /** Bundle identifiers on a Mac; desktop file ids, app ids or window classes on Linux. */
  apps: string[];
  enabled: boolean;
  bindings: Bindings;
  dpi?: number;
}
export type Thumbwheel = { type: 'native' } | { type: 'scroll'; speed: number } | { type: 'zoom'; speed: number } | { type: 'actions'; left: Action; right: Action; stepDegrees: number };

export type Button = 'left' | 'right' | 'middle' | 'back' | 'forward';
/** A Mac says `keyCode` and `modifiers` (`control`, `option`, `shift`, `command`, `fn`), Linux `keys` (`KEY_LEFTCTRL`, `KEY_C`). */
export interface Keys { keyCode?: number; modifiers?: string[]; keys?: string[]; /** `⌘C`, `Ctrl+C` */ display?: string }
export type Action =
  | { type: 'default' }
  | { type: 'none' }
  /** One of actions.json. */
  | { type: 'builtin'; id: string }
  | ({ type: 'keys' } & Keys)
  | { type: 'mouse'; button: Button }
  | { type: 'command'; command: string }
  /** A link, a file, a folder or an app. */
  | { type: 'open'; target: string }
  /** One of the Shortcuts app. Only on a Mac. */
  | { type: 'shortcut'; name: string }
  | { type: 'text'; text: string }
  | { type: 'set-dpi'; dpi: number }
  /** Only as long as it is held. */
  | { type: 'shift-dpi'; dpi: number }
  /** Counted from 0. */
  | { type: 'switch-host'; host: number }
  | ({ type: 'gestures' } & Gestures)
  | { type: 'macro'; steps: Step[] };
/** Something is held down, and the hand moves. */
export interface Gestures {
  /** Four ways to go; or the page moves along; or it gets larger and smaller. */
  mode: 'directional' | 'pan' | 'zoom';
  up?: Action;
  down?: Action;
  left?: Action;
  right?: Action;
  /** It was pressed, and not moved. */
  click?: Action;
  thresholdMM?: number;
  /** `move`: as soon as it has gone far enough. `release`: only when it is let go. */
  trigger?: 'move' | 'release';
  /** It goes on for as long as the hand does. */
  repeatVertical?: boolean;
  repeatHorizontal?: boolean;
  panSpeed?: number;
  /** The page sticks to the hand. */
  panInvert?: boolean;
  zoomSpeed?: number;
}
export type Step =
  | ({ step: 'keys' } & Keys)
  | { step: 'builtin'; id: string }
  | { step: 'click'; button: Button }
  | { step: 'delay'; ms: number }
  | { step: 'command'; command: string }
  | { step: 'open'; target: string }
  | { step: 'shortcut'; name: string }
  | { step: 'text'; text: string }
  | { step: 'switch-host'; host: number };

// What is said -------------------------------------------------------------------------------------------------------------------------
/** To the agent. Every one gets a `Reply`. */
export type Request =
  /** From now on every `state` is told; with `flag` also what the hand does. Answers with the state. */
  | { cmd: 'hello'; flag?: boolean }
  | { cmd: 'state' }
  /** What the hand does is told, or isn't any more: the window can't be seen. */
  | { cmd: 'monitor'; flag: boolean }
  | { cmd: 'set-device-config'; device: string; deviceConfig: DeviceConfig }
  | { cmd: 'set-general'; general: General }
  /** All of it at once. `name`: a `Config` as text. */
  | { cmd: 'set-config'; name: string }
  | { cmd: 'switch-host'; device: string; host: number }
  | { cmd: 'set-host-name'; device: string; host: number; name: string }
  /** Tries something out. */
  | { cmd: 'run-action'; device?: string; action: Action }
  /** The mouse taps the hand once. `name`: one of `waveforms`. */
  | { cmd: 'play-haptic'; device: string; name: string }
  /** As Mouse Master sets a mouse up that it sees for the first time. */
  | { cmd: 'reset-device'; device: string }
  /** One that isn't connected goes, with everything that was set for it. */
  | { cmd: 'forget-device'; device: string }
  /** The system is asked to allow it: it opens the place where that is done, or asks for a password. */
  | { cmd: 'allow'; name: 'hear' | 'press' }
  | { cmd: 'quit-conflict'; name: string }
  /** Answers when it knows, with a sentence in `text`. */
  | { cmd: 'check-updates' }
  /** It takes over now, and the window comes back by itself. */
  | { cmd: 'install-update' }
  /** Somebody has looked at what is new. */
  | { cmd: 'seen-news' }
  | { cmd: 'quit' };
/** To the host of the window. */
export type HostRequest =
  /** The first picture is there: the window can be shown. */
  | { cmd: 'ready' }
  | { cmd: 'set-start'; flag: boolean }
  /** In the browser. Only `https:`. */
  | { cmd: 'open-url'; name: string }
  /** Every app of this computer, as JSON in `text`: `AppInfo[]`. */
  | { cmd: 'apps' }
  /** The picture of an app, 128 px, as a data URL in `text`. `name`: its id. */
  | { cmd: 'icon'; name: string }
  /** Somebody picks a file, a folder or an app. `text`: where it is, or nothing. */
  | { cmd: 'pick'; name: 'app' | 'file' }
  /** The names in the Shortcuts app, as JSON in `text`: `string[]`. */
  | { cmd: 'shortcuts' }
  /** `text` goes into a file that somebody chooses. `name`: what it is called at first. Not `ok`, but no `error` either, if nobody has chosen one. */
  | { cmd: 'save'; name: string; text: string }
  /** What is in a file that somebody chooses, in `text`. */
  | { cmd: 'open' }
  /**
   * The next keys belong to the window, also those that the menu bar would take. Each comes as a `key` message. `ok: false`:
   * the page hears them itself.
   */
  | { cmd: 'record'; flag: boolean }
  /** The window goes along with the pointer, until it is let go. */
  | { cmd: 'drag' }
  /** A double click at the top of the window: whatever the system does then. */
  | { cmd: 'zoom' };
export interface AppInfo { id: string; name: string }
export interface Reply { ok: boolean; error?: string; text?: string; state?: AgentState }

/** What comes without being asked for. */
export type Message =
  | { event: 'state'; state: AgentState }
  | { event: 'button'; device: string; control: string; pressed: boolean }
  | { event: 'gesture'; device: string; control: string; gesture: 'up' | 'down' | 'left' | 'right' | 'click' }
  /** In counts of the mouse, while a button with a gesture is held. */
  | { event: 'motion'; device: string; dx: number; dy: number }
  // From the host.
  /** The agent has gone. The host looks for it, starts it, and sends a `state` when it is back. */
  | { event: 'gone' }
  | ({ event: 'key'; /** Nothing but ⌘, ⌥, ⌃ or ⇧ so far. */ only?: boolean } & Keys)
  /** The window is to show this: `settings`, `news`, or the id of a mouse. */
  | { event: 'show'; name: string }
  /** The window is in front, or isn't; it can be seen, or can't. */
  | { event: 'window'; active: boolean; visible: boolean };
