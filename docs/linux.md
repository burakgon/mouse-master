# Mouse Master on Linux

One file for every distribution, on x86-64, with Wayland or X11. It brings what it needs, so there is nothing to install before.

## What it does the first time

1. **It moves in.** Wherever you open the download, it puts itself into `~/.local/bin/mouse-master`, and Mouse Master into your menu of applications. Then you can delete the download.
2. **It starts its service**, which hears your mice while the window is closed. From now on it starts when you log in.
3. **It asks for your password, once.** That puts one file into `/etc/udev/rules.d`. It says that whoever sits at the computer may hear mice, and press keys. Nothing of Mouse Master ever runs as root, and nobody has to join a group.

Until then, and whenever you pause it, your mouse works as it came.

**To be rid of it:** `mouse-master --remove` takes everything away again but your settings, which are in `~/.config/mouse-master`.

**You had 0.1.0?** Open the file. It takes the place of the old one, and everything you have set is still there.

## What works where

| | KDE Plasma | Hyprland | Sway | GNOME | Others on X11 |
| --- | :---: | :---: | :---: | :---: | :---: |
| Buttons, hold and move, keys, wheel, pointer | ● | ● | ● | ● | ● |
| Close, full screen, lock | ● | ● | ● | ● | ● |
| The next desktop, and windows | ● | ● | ● | by its shortcuts | |
| Overview | ● | with the plugin hyprexpo | | by its shortcuts | |
| A setup for each app | ● | ● | ● | on X11 | ● |
| Symbol in the tray | ● | if your bar has a tray | if your bar has a tray | with an extension | ● |

What isn't there for your desktop isn't offered either. If it has a shortcut for it, give that to the button. GNOME on Wayland doesn't tell anybody which app is in front. So there your mouse does the same everywhere, and the window says so.

## When something is wrong

Ask it first. It looks at everything it needs, and says in a sentence what is missing:

```sh
mouse-masterctl doctor
```

**The buttons do nothing.** The window has a line about it, with a button that asks for your password again. By hand: `mouse-master --allow`.

**Things happen twice.** Something else is after the same buttons, such as Solaar, logiops or Input Remapper. Use one of them at a time. If the window knows the other one it says so, and offers to quit it.

**“Cannot mount AppImage”.** Your system has no FUSE. Install `fuse3`, or on older ones `fuse`, and open the file again.

**The window is black, or there is no light in it.** Try `MOUSE_MASTER_LIBRARIES=own mouse-master`, which takes the libraries that come along instead of those of your system. `MOUSE_MASTER_LIGHT=0 mouse-master` leaves out the light. [Tell us](https://github.com/burakgon/mouse-master/issues/new?template=1-wrong.yml) which of them helped, and which graphics card you have.

**There is a “Mouse Master” touchpad in your settings.** That is how zooming works: it pinches, as two fingers do. Leave it on.

**Something else.** This is what the service has to say about it:

```sh
journalctl --user -u mouse-master -b
```

## Without systemd

Then it starts by an entry in `~/.config/autostart`. If your desktop doesn't look there, have it start `~/.local/share/mouse-master/bin/mouse-masterd` when you log in. In Hyprland that is `exec-once = ~/.local/share/mouse-master/bin/mouse-masterd`.

## From the command line

`mouse-masterctl` is in `~/.local/bin` as well, and talks to the service:

```console
$ mouse-masterctl list                      # your mice
$ mouse-masterctl info                      # everything about one
$ mouse-masterctl set dpi=1600 smartShift=true
$ mouse-masterctl bind back copy
$ mouse-masterctl bind right gestures       # hold it and move
$ mouse-masterctl bind middle '{"type":"open","target":"https://bgnresearch.com"}'
$ mouse-masterctl actions                   # everything a button can do on this desktop
$ mouse-masterctl monitor                   # what you press, as it happens
$ mouse-masterctl update                    # is there a new version?
```

Everything is also in one file that is made to be read, `~/.config/mouse-master/config.toml`. [What can be in it](../linux/docs/configuration.md)

## How it works

The service is one small program in Rust. A mouse that nothing is set for stays as it came: of that one it only hears the buttons, so that the window can show which one you press. Mice of Logitech are talked to directly, in their own language (HID++), and only the buttons you have given something are taken from them. Those of everybody else are heard through the system, and passed on without what you have changed. Keys, clicks and scrolling go out through `uinput`, so every desktop and every app understands them. The window is another program, and there only while it is open. [More about how it is built](../linux/docs/architecture.md)

A few times a day it looks for a new version and fetches it. That one is only taken if it is signed by us and starts on your computer, and it takes over while the window is closed. In *Settings* you can turn that off.
