<h1 align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/pictures/mouse-master.png" />
    <img src="docs/pictures/mouse-master.webp" width="100%" alt="Mouse Master: a mouse of glass lies on a dark desk, and the pointer is the light over it. A button of the real mouse is pressed, and what it does stands there in letters of light. In Blender the light is orange, and the buttons do something else. Then another mouse is taken from the list." />
  </picture>
</h1>

<p align="center">
  <a href="https://github.com/burakgon/mouse-master/releases/latest/download/Mouse-Master.zip"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/pictures/mac-dark.png" /><img src="docs/pictures/mac.png" width="214" alt="Download for Mac" /></picture></a>
  <a href="https://github.com/burakgon/mouse-master/releases/latest/download/Mouse-Master-x86_64.AppImage"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/pictures/linux-dark.png" /><img src="docs/pictures/linux.png" width="214" alt="Download for Linux" /></picture></a>
</p>

<p align="center">
  <sub>Free and open source. For macOS 14 or later, and for every Linux. <a href="CHANGELOG.md">What is new</a></sub>
</p>

Hold the right button and move, and you go through your tabs. Press the wheel, and the music starts. Open Blender, and the same buttons undo and redo. Your mouse could do that all along: it only had nobody to tell it.

Mouse Master is a small app for macOS and Linux, and it works with every mouse. There is no account to make, nothing to pay, and nobody who listens.

## Every mouse

<p align="center">
  <img src="docs/pictures/mice.webp" width="100%" alt="Six mice of glass beside each other: one with a thumb wheel, a light one, a flat one that is touched, an upright one, a trackball, and one with twelve buttons at the side." />
</p>

**Whoever has made it.** Connect a mouse by cable, receiver or Bluetooth, and it is there: its buttons, its wheel, its pointer. Press a button on the real one, and the window shows which it is and what it does.

Some mice can do more, and there Mouse Master speaks their own language. So far that is the one of Logitech:

| | Every mouse | Logitech MX, Lift, Ergo and the like |
| --- | :---: | :---: |
| Every button but the left one does what you want | ● | ● with the thumb button, the mode button, the thumb wheel |
| Hold a button and move | ● | ● |
| A setup for each app | ● | ● |
| Pointer speed | ● | ● the sensor's own, up to 8000 dpi |
| How far the wheel goes, and which way round | ● | ● |
| Smooth scrolling | ● on a Mac | ● |
| Battery | ● where the system knows it | ● |
| Wheel that turns freely, several computers, haptics | | ● |

[Which mice, and what we know about them](docs/mice.md)

## Every button

<p align="center">
  <img src="docs/pictures/move.webp" width="100%" alt="The right button of a mouse, with “Hold and move” chosen: up opens a tab, down closes it, left and right go through them." />
</p>

**Hold it and move.** Up, down, left and right are four more things that one button can do: go through desktops, tabs or windows, make it louder, move the page, zoom. A press is still a press.

**Press it.** There is much to choose from, and your own: keys, an app, a file, a page, a command, and on a Mac a text to type or a shortcut of macOS. Type a few letters, and it is found.

<p align="center">
  <img src="docs/pictures/row.webp" width="100%" alt="Several things in a row, like beads on a string: copy, wait 0.2 seconds, new tab, paste, return." />
</p>

**Several in a row.** Copy, open a tab, paste, return: put them on a string, and one press looks up what is marked.

## Every app

<p align="center">
  <img src="docs/pictures/app.webp" width="100%" alt="The setup for Blender. The light is orange, and the three buttons that do something else there are marked." />
</p>

**Buttons of its own for each app.** They change the moment the app comes to the front. *Set it up for me* fills in what suits it, and the rest stays as everywhere. (Only GNOME on Wayland tells nobody which app is in front, so there your mouse does the same in all of them.)

## Every turn of the wheel

<p align="center">
  <img src="docs/pictures/scrolling.webp" width="100%" alt="Scrolling: a page of a book lies under the glass and glides. Beside it are its direction, its speed, and how the wheel turns." />
</p>

**It glides.** Smooth scrolling with the speed and the direction you like, for the mouse alone. If your mouse has a thumb wheel, it scrolls sideways, zooms around the pointer like two fingers do, or makes it louder.

## It stays out of the way

- **Small.** What works in the background is native, written in Swift for the Mac and in Rust for Linux. It does nothing while you do nothing. The window is there only while you look at it.
- **It takes only what you give it.** A button that is as it came is left alone. When Mouse Master stops, everything is as it was before.
- **Private.** Nothing about you leaves your computer. The only thing it ever asks for on the internet is whether there is a new version, and you can turn that off.
- **It keeps itself up to date.** New versions come while the window is closed, and only if they are signed by us. Then it tells you [what is new](CHANGELOG.md).

## Installing

<table>
  <tr>
    <th align="left">Mac</th>
    <td><a href="https://github.com/burakgon/mouse-master/releases/latest/download/Mouse-Master.zip">One app</a> for Apple silicon and Intel, with macOS 14 or later. Signed and notarized. Unzip it, and put it into <i>Applications</i>.</td>
  </tr>
  <tr>
    <th align="left">Linux</th>
    <td><a href="https://github.com/burakgon/mouse-master/releases/latest/download/Mouse-Master-x86_64.AppImage">One file</a> for every distribution, on Wayland and X11.</td>
  </tr>
</table>

<details>
<summary><b>On a Mac</b>: what it asks you for</summary>

- **Input Monitoring** (System Settings, Privacy & Security) lets it hear the mouse.
- **Accessibility** lets it press keys, click and scroll for you.

The window leads you to both, once. Coming from Mouse Master 1? It updates itself, and everything you have set is still there. [More about the Mac](docs/mac.md)

</details>

<details>
<summary><b>On Linux</b>: how to start it</summary>

Allow the file to be run (*Properties, Permissions* in your file manager) and open it. Or in a terminal:

```sh
curl -fL -o /tmp/Mouse-Master https://github.com/burakgon/mouse-master/releases/latest/download/Mouse-Master-x86_64.AppImage
chmod +x /tmp/Mouse-Master && /tmp/Mouse-Master
```

It puts itself into `~/.local/bin` and into the menu of applications, starts when you log in, and asks for your password once, so that it may hear your mice. You can delete the download. [More about Linux](docs/linux.md)

</details>

## More

- [Which mice, and what we know about them](docs/mice.md)
- [Mouse Master on a Mac](docs/mac.md) and [on Linux](docs/linux.md): permissions, the command line, when something is wrong
- [Building it, and helping](CONTRIBUTING.md). Tell us about your mouse: that helps most.

## Thanks

To the people who found out how mice talk: the [Solaar](https://github.com/pwr-Solaar/Solaar) and [logiops](https://github.com/PixlOne/logiops) projects, and Logitech for the parts of [HID++](https://github.com/Logitech/cpg-docs) it has published. And to those behind [Tauri](https://tauri.app), [zbus](https://github.com/dbus2/zbus) and [evdev](https://github.com/emberian/evdev).

<br />

<p align="center">
  <img src="docs/pictures/no-trap.webp" width="560" alt="Somebody walks away with a large piece of cheese and waves. A bearded man with a glass of tea holds the bar of the mousetrap open with one hand." /><br />
  <sub>Free cheese. There is no trap.</sub>
</p>

<p align="center">
  <a href="https://bgnresearch.com/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/pictures/made-dark.png" /><img src="docs/pictures/made.png" width="200" alt="Made by BGN Research" /></picture></a><br />
  <sub><a href="LICENSE">GPL-3.0-or-later</a> © Burak Goncu, BGN Research. Mouse Master has nothing to do with the makers of the mice. Their names belong to them.</sub>
</p>
