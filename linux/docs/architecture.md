# How it is built

Two programs, and one language between them.

- **`mouse-masterd`** is the service. It has the mice, knows what is set, and does what the hand asks for. It runs for as long as somebody is logged in.
- **`mouse-master`** is the window (`window/`), and there only while it is open. It shows what the service says and tells it what to change. Its pages are the ones of the Mac (`ui/`).

`mouse-masterctl` says the same things as the window, from a terminal. The language is described in [`contract/`](../../contract/README.md); the tests of the service read it, so neither can change alone.

```
              ┌───────────────────────── mouse-masterd ─────────────────────────┐
 hidraw    ──▶│ node ─▶ actor ─┐                                                │
 (Logitech)   │                ├─▶ hand ─▶ gestures ─▶ executor ────────────────┼─▶ uinput
 evdev     ──▶│ mice ─▶ plain ─┘    ▲                     └─────────────────────┼─▶ the desktop
 (all mice)   │                     │ which app is in front, what is set         │
              └─────────────────────┼───────────────────────────────────────────┘
                                    ▼ Say, Said
                     mouse-master (window), mouse-masterctl
```

| Folder | What is in it |
| --- | --- |
| `crates/hidpp` | HID++, the language of Logitech's mice, over hidraw. `sim` plays mice and receivers that aren't there. |
| `crates/daemon` | The service. |
| `crates/ctl` | `mouse-masterctl` |
| `crates/update` | Finds a newer version, fetches it, checks who signed it, and puts it in place. |
| `window/` | The window, and `start`, the first program in the file: it settles in, and takes everything away again. |
| `data/`, `packaging/` | What gets installed, and how the one file is made. |

## The mice

**Those of Logitech** (`devices/node`, `devices/actor`) are asked what they can do, and set accordingly. They hand over the buttons that have something to do, and only those; everything else goes on as it came. When the service ends it gives them back.

**All others** (`devices/mice`, `devices/plain`, `devices/ear`) are heard through their event nodes. While nothing is set for one, only its buttons are listened to, and it isn't touched. As soon as something is, the service takes the mouse over and passes on what it says through a copy with the same name, ids and abilities, so that the desktop keeps its own settings for it. That costs about 0.03 ms. Mouse Master also hears Logitech's mice this way for what they can't hand over, such as holding the right button.

Nothing may ever get stuck, so all of this is let go when a mouse is pulled out, the computer goes to sleep, somebody else has the seat, or the service ends. If it is killed, the kernel does the same: it closes the node and the copy, and lets go of every button.

**What the hand does** (`devices/hand`) is the same for both: which button is held, which gesture is being drawn (`gestures`), and which setup counts for the app in front.

## What it does

`actions/exec` does what an action says:

- Keys, clicks and scrolling come from virtual devices (`input`). Smooth zoom comes from a virtual touchpad on which two fingers move (`touchpad`).
- Overview, desktops and windows are asked for in the words of each desktop: KWin, Hyprland (`hyprland`, also with a configuration in Lua) and Sway. Everywhere else it presses the usual shortcuts. `actions/catalog` knows what works where.
- Programs are started by the user's systemd, and not by the service. Otherwise they would end with it, and could do no more than it may.

## Which app is in front

KDE says it through a small script in KWin, Hyprland and Sway through their sockets (`window`), and X11 through a property that every window manager keeps (`x11`). GNOME on Wayland says it to nobody, so there is one setup for everything there, and `followsApps` is `false`.

## On the session bus

Name `io.github.burakgon.MouseMaster.Daemon`, object `/io/github/burakgon/MouseMaster/Daemon`, interface `io.github.burakgon.MouseMaster.Daemon2`:

| | |
| --- | --- |
| `Say(s request) → s reply` | A `Request` and its `Reply`, as JSON. |
| `Said(s message)` | A `Message`. Told once somebody has said `hello`, until they leave the bus. |
| `Version` | |

```sh
busctl --user call io.github.burakgon.MouseMaster.Daemon /io/github/burakgon/MouseMaster/Daemon \
  io.github.burakgon.MouseMaster.Daemon2 Say s '{"cmd":"state"}'
```

## What it keeps

Everything that is set is in [`config.toml`](configuration.md). `~/.local/state/mouse-master/state.json` has what is only remembered: the mice that have been here, and which version ran last.

**Updates** (`updates`): a few times a day it looks for a newer version. That one is fetched, checked and put in the place of the file. It takes over once no window is open and no button is held. One that doesn't start is not tried again, and the version before goes on.

**The symbol in the tray** (`tray`) is drawn by the desktop (StatusNotifierItem). Where nobody draws such symbols, nothing happens.

## Trying and testing

```sh
mouse-masterd --demo                          # three mice that aren't there; --showcase moves them, too
cargo test --workspace                        # a few seconds
cargo test -p mouse-masterd -- --ignored      # with the kernel: real event nodes and real virtual mice
packaging/build.sh test                       # as GitHub does it, in a container
```

`src/tests.rs` drives the service with simulated mice and looks at what the desktop would get. `tests/whole.rs` starts the program itself on a bus of its own and needs `dbus-daemon`.

The tests with the kernel make mice through `/dev/uinput`, so they need to open that and `/dev/input/event*`. The easiest way is to run them as root:

```sh
CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUNNER="sudo -E" cargo test -p mouse-masterd -- --ignored
```
