# Building it, and helping

Thank you for helping! The most useful thing takes a minute: [tell us about your mouse](https://github.com/burakgon/mouse-master/issues/new?template=2-mouse.yml), whether it gets along with Mouse Master or not.

## Where everything is

One repository, one window, and a service for each system that is at home there.

| | |
| --- | --- |
| `ui/` | The window: TypeScript and WebGL, without a framework. The same on both systems. |
| `contract/` | The language in which the window talks to the services. `types.ts` says what there is, `actions.json` everything a button can do, and `examples/` is what the tests of all three are run against. |
| `mac/` | The Mac app, in Swift: the service in the background, the menu bar, the shell around the window, `mmctl`. |
| `linux/` | The Linux app, in Rust: the service `mouse-masterd`, `mouse-masterctl`, the shell around the window, and what makes one file of it. |
| `VERSION`, `CHANGELOG.md` | One version and one changelog for both. The window shows that very changelog. |

```
 your mouse ──▶ service ──▶ keys, clicks, scrolling, desktop
                 │    ▲
          state  ▼    │  what is changed
                  window
```

The service knows what is set and does all the work. The window only shows it and asks for changes, and it can be closed at any time.

## Building

**The window** needs Node 22.12 or newer. Without a service it talks to an example, with mice of different makers:

```sh
cd ui && npm ci
npm run dev            # what it prints, or with ?os=linux, ?mice=none, ?locked, ?ready
npm test               # clicks through all of it in Chrome, in about ten seconds
```

**On a Mac** you need Xcode 26 or its command line tools:

```sh
mac/scripts/build.sh                 # mac/build/Mouse Master.app
mac/scripts/install.sh               # builds it, and puts it into /Applications
cd mac && swift test
```

**On Linux** you need Rust and `libudev`, and WebKitGTK for the window. Or only Docker, for the last two:

```sh
cd linux
cargo run -p mouse-masterd -- --demo -v     # the service with mice that aren't there
packaging/test.sh                           # form, lints and tests of the service and the window
packaging/build.sh                          # the one file, in a container
packaging/starts.sh build/*.AppImage        # opens it on four systems that have never seen it
```

**All tests at once**, as GitHub runs them, in about a minute:

```sh
scripts/check.sh
```

## What we care about

- **A mouse always goes on working.** The service leaves alone what nobody has changed, and gives back what it has taken when it stops. Whatever writes to a mouse needs a test.
- **Every mouse counts.** What only one maker's mice can do is shown for those alone, and never in the way of the others.
- **It says what it does in plain words.** No jargon, no abbreviations, nothing that has to be looked up. Two or three words are better than ten.
- **It moves, and it is quick.** Every movement in the window goes with springs and can be interrupted. When nothing happens nothing is drawn.
- **What both have to know is in `contract/`.** Change it there first, then in the window and in both services. The tests tell you what you have forgotten.
- Respect trademarks: say what a mouse is called, but use no logos and no photos of the makers.

Match the code around yours, keep each commit about one thing, and say in it why. What you contribute is under the [GPL-3.0-or-later](LICENSE), like the rest.

## Releasing

Write what is new into `CHANGELOG.md` under the new version, put the version into `VERSION`, and open a pull request. At the same moment:

```sh
scripts/release.sh --dry     # everything but publishing: try what is in build/release
scripts/release.sh           # publishes exactly that
```

Nothing is made twice and nothing is waited for twice. The file for Linux is the one that GitHub makes from this commit, tests and opens on four systems. Meanwhile the Mac in front of you builds, signs and notarizes its app. Both appear together, and every installed copy finds them within a few hours. Then GitHub tries what is out, as people get it: whether it opens for somebody new, and whether the version before becomes this one. It needs the Developer ID certificate and the key for Linux, so only we can do it.
