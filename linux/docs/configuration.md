# What can be set

Everything is in `~/.config/mouse-master/config.toml`. The window and `mouse-masterctl` write it for you. To write in it yourself, stop the service first, or your changes are overwritten:

```sh
systemctl --user stop mouse-master
```

What isn't in it is left as the mouse has it. A file of version 0.1.0 is still understood, and written anew with the names below.

## For everything

These are the values it starts with:

```toml
[general]
showMenuBarIcon = true      # the symbol in the tray
osd = true                  # what changes is shown on the screen for a moment
notifications = true        # says when a battery is low …
lowBatteryPercent = 15      # … which is from here on
appProfiles = true          # setups for single apps count
paused = false              # every mouse is as it came for now
checkForUpdates = true      # looks for newer versions, and puts them in place
sounds = true               # the window makes sounds
```

## For a mouse

Each has a part of its own, by its id. `mouse-masterctl list` says which one that is. A mouse of Logitech has the same id with a cable, a receiver and Bluetooth, and the others have one that begins with `plain-`.

```toml
[devices."b034-5C8F7AF8"]
title = "On my desk"        # what you call it
```

### Pointer, wheel and the rest

```toml
[devices."b034-5C8F7AF8".settings]
dpi = 1600
smartShift = true
smoothScroll = true
```

| | | |
| --- | --- | --- |
| `pointerSpeed` | 0.1 to 3 | Where the mouse itself has only one speed. 1 is as it came. |
| `scrollSpeed` | 0.1 to 10 | The same for the wheel. |
| `invertScroll` | `true`, `false` | The wheel turns the other way round. |
| `dpi` | a number | How fine the sensor is. It is set to the nearest that the mouse knows. |
| `dpiPresets` | up to 8 numbers | What `dpi-cycle`, `dpi-up` and `dpi-down` go through. |
| `reportRate` | times a second | How often the mouse says where it is. |
| `hostMode` | `true`, `false` | What is set here counts, and not the memory of the mouse. |
| `wheelMode` | `"ratchet"`, `"free-spin"` | How the wheel turns when the mouse connects. |
| `smartShift` | `true`, `false` | The wheel lets go by itself when you turn it fast. |
| `smartShiftThreshold` | 1 to 50 | At which push: 1 is a light one, 50 is hardly ever. |
| `smartShiftTorque` | 1 to 100 | How firm its notches are. |
| `smoothScroll` | `true`, `false` | Finer than whole notches. |
| `thumbwheelInvert` | `true`, `false` | The thumb wheel turns the other way round. |
| `haptics`, `hapticsLevel` | `true`, `false`; 0 to 100 | Whether it taps the hand, and how hard. |

The first three work with every mouse, and with one of Logitech where it can. The others are only for mice that have them. `mouse-masterctl info` says what yours can do.

### Buttons

```toml
[devices."b034-5C8F7AF8".bindings.buttons]
back = { type = "builtin", id = "copy" }
forward = { type = "keys", keys = ["KEY_LEFTCTRL", "KEY_V"] }
middle = { type = "gestures", mode = "pan" }
```

Every mouse has `right`, `middle`, `back` and `forward`, as far as it has these buttons, and more of them are `button-6`, `button-7` and so on. Logitech's also have `gesture`, `mode-shift`, `scroll-left`, `scroll-right`, `dpi`, `haptic-panel`, and `cid-` with a number for anything else. A button that isn't there does what it always did.

### Thumb wheel

```toml
[devices."b034-5C8F7AF8".bindings]
thumbwheel = { type = "zoom", speed = 1.0 }
thumbwheelTap = { type = "builtin", id = "play-pause" }
```

It can also be `{ type = "scroll", speed = 1.5 }`, or do something for each step: `{ type = "actions", left = …, right = …, stepDegrees = 20 }`. Without anything it scrolls to the side.

### While an app is in front

What is set here counts instead, and everything else stays as it is.

```toml
[[devices."b034-5C8F7AF8".profiles]]
id = "gimp"
name = "GIMP"
apps = ["org.gimp.GIMP"]    # its desktop file, app id or window class
enabled = true
dpi = 800
bindings.buttons.forward = { type = "keys", keys = ["KEY_LEFTCTRL", "KEY_Z"] }
```

## What a button can do

| `type` | With | |
| --- | --- | --- |
| `default` | | What it always did. |
| `none` | | Nothing. |
| `builtin` | `id` | One of those that `mouse-masterctl actions` lists for your desktop. |
| `keys` | `keys` | Presses them, for as long as the button is held. `KEY_LEFTCTRL`, `KEY_F5`, `KEY_VOLUMEUP`: the names are those of Linux. |
| `mouse` | `button` | `left`, `right`, `middle`, `back` or `forward`. |
| `open` | `target` | A link, a file, a folder, or an app by its desktop file. |
| `command` | `command` | Runs it in a shell. |
| `set-dpi` | `dpi` | From now on. |
| `shift-dpi` | `dpi` | For as long as the button is held. |
| `switch-host` | `host` | To another computer of the mouse, counted from 0. |
| `gestures` | see below | Hold it, and move the mouse. |
| `macro` | `steps` | One thing after the other. |

```toml
[devices."plain-1bcf-0053".bindings.buttons.middle]
type = "macro"
steps = [
  { step = "keys", keys = ["KEY_LEFTCTRL", "KEY_C"] },
  { step = "delay", ms = 100 },
  { step = "open", target = "https://bgnresearch.com" },
]
```

A step can also be a `builtin`, a `click` with its `button`, a `command`, or a `switch-host`.

### Hold and move

These are the values it starts with:

```toml
[devices."plain-1bcf-0053".bindings.buttons.right]
type = "gestures"
mode = "directional"        # or "pan": the page moves along; or "zoom": up is larger, down is smaller
up = { type = "builtin", id = "mission-control" }
down = { type = "builtin", id = "show-desktop" }
left = { type = "builtin", id = "space-left" }
right = { type = "builtin", id = "space-right" }
click = { type = "builtin", id = "mission-control" }    # pressed, and not moved
thresholdMM = 7.0           # how far that is
trigger = "move"            # as soon as it is far enough; "release": only when it is let go
repeatVertical = false      # goes on for as long as the hand does, for the volume, say
repeatHorizontal = false
panSpeed = 1.0
panInvert = false           # the page sticks to the hand
zoomSpeed = 1.0
```
