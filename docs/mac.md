# Mouse Master on a Mac

It needs macOS 14 or later, on Apple silicon or Intel.

## What it asks you for

macOS wants you to allow two things, once. The window leads you to both, and goes on by itself as soon as it may.

- **Input Monitoring** is how an app may hear a mouse.
- **Accessibility** is how it may press keys, click and scroll for you.

Until then, and whenever you pause it, your mouse works as it came.

## When something is wrong

**I have allowed both, and the buttons still do nothing.** In *System Settings, Privacy & Security* turn Mouse Master off and on again under both. If there is an older one in the list, take it away with the minus.

**Things happen twice.** Something else is after the same buttons: Logi Options+, BetterMouse, SteerMouse, Mac Mouse Fix, LinearMouse. The window says so, and offers to quit it. Use one of them at a time.

**A mouse isn't there.** Turn it off and on, or plug it in again. Trackpads and tablets are left alone on purpose. If it is still missing, [tell us](https://github.com/burakgon/mouse-master/issues/new?template=2-mouse.yml).

**It crashed.** macOS starts it again within seconds, and it goes on where it was.

**I want to be rid of it.** Quit it in the menu bar and put it into the Trash. What you have set is in `~/Library/Application Support/Mouse Master`.

## From the command line

`mmctl` is inside the app and talks to the part that works in the background. This puts it where your shell finds it:

```sh
sudo ln -s "/Applications/Mouse Master.app/Contents/Helpers/mmctl" /usr/local/bin/mmctl
```

```console
$ mmctl status                             # your mice, and how they are set
$ mmctl set dpi=1600 scrollSpeed=1.3
$ mmctl bind back copy
$ mmctl bind right gestures                # hold it and move
$ mmctl bind middle '{"type":"text","text":"Best regards"}'
$ mmctl actions                            # everything a button can do
$ mmctl watch                              # what you press, as it happens
$ mmctl update                             # is there a new version?
```

Everything is also in one file, `~/Library/Application Support/Mouse Master/config.json`. *Settings, Save all setups* writes a copy of it.

## Fine tuning

For those who feel every millisecond:

```sh
defaults write com.burakgon.MouseMaster ScrollSmoothing -float 0.065          # seconds
defaults write com.burakgon.MouseMaster ScrollPointsPerNotch -float 42
defaults write com.burakgon.MouseMaster ThumbwheelPointsPerTurn -float 520
defaults write com.burakgon.MouseMaster ChromiumPinchOpening -bool false      # Chrome begins to zoom later
```

Quit Mouse Master in the menu bar and open it again afterwards.

## How it works

One small process is started by macOS when you log in. It hears every mouse through the system, and talks to those of Logitech directly, in their own language (HID++). It is asked for nothing you haven't set: a button without anything of its own isn't even looked at. Smooth scrolling and zooming are sent as the same events that a trackpad makes, so every app understands them. The window is a second process, and there only while it is open.
