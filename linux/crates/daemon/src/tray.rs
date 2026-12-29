//! The symbol in the tray: the mice and how full their batteries are, and the way to the window.
//!
//! The desktop draws it (StatusNotifierItem). Where nobody does, as in GNOME without an extension, nothing happens, and
//! it comes by itself as soon as somebody does.

use std::sync::Arc;
use std::time::Duration;

use ksni::menu::StandardItem;
use ksni::{MenuItem, Status, ToolTip, Tray, TrayMethods};
use serde_json::json;
use tokio::sync::broadcast::error::RecvError;
use tracing::debug;

use crate::contract::{Phase, Request, State};
use crate::dbus;
use crate::devices::snapshot::DeviceSnapshot;
use crate::devices::{DaemonEvent, Shared};
use crate::memory::VERSION;

const ICON: &str = "io.github.burakgon.MouseMaster-symbolic";
const PAUSED: &str = "io.github.burakgon.MouseMaster-paused-symbolic";

/// What a line of the menu does.
#[derive(Debug, Clone, PartialEq)]
enum Does {
    Nothing,
    /// The window, and what it shows.
    Open(String),
    Pause(bool),
    Update,
    Quit,
}

/// Everything that there is to see. It is only drawn anew if something of it is different.
#[derive(Debug, Clone, PartialEq)]
struct Seen {
    paused: bool,
    /// The system doesn't let Mouse Master do its work yet.
    locked: bool,
    tip: String,
    /// `None` is a line between them.
    menu: Vec<Option<(String, Does)>>,
}

fn battery(mouse: &DeviceSnapshot) -> Option<String> {
    let battery = mouse.battery?;
    Some(format!("{}%{}", battery.percent?, if battery.charging { " ⚡\u{FE0E}" } else { "" }))
}

impl Seen {
    fn new(state: &State, called: impl Fn(&DeviceSnapshot) -> String) -> Seen {
        let open = |show: &str| Does::Open(show.into());
        let (paused, permissions) = (state.config.general.paused, &state.permissions);
        let locked = !permissions.hear || !permissions.press;
        let line = |mouse: &DeviceSnapshot| {
            [Some(called(mouse)), battery(mouse)].into_iter().flatten().collect::<Vec<_>>().join("  ")
        };
        let mice: Vec<_> = state.devices.iter().filter(|d| d.online).collect();
        let shown = mice.iter().find(|m| battery(m).is_some()).or(mice.first());

        let mut menu = Vec::new();
        if locked {
            menu.extend([Some(("The system asks you first".into(), open(""))), None]);
        }
        menu.extend(mice.iter().map(|m| Some((line(m), open(&m.id)))));
        if mice.is_empty() {
            menu.push(Some(("No mouse here".into(), Does::Nothing)));
        }
        menu.extend([None, Some(("Open Mouse Master".into(), open("")))]);
        menu.push(Some((if paused { "Resume" } else { "Pause" }.into(), Does::Pause(!paused))));
        menu.extend(news(state).map(Some));
        menu.extend([None, Some(("Quit Mouse Master".into(), Does::Quit))]);
        Seen { paused, locked, tip: shown.map_or("Mouse Master".into(), |m| line(m)), menu }
    }
}

/// What an update is doing, or what was new in the last one.
fn news(state: &State) -> Option<(String, Does)> {
    let update = state.update.clone().unwrap_or_default();
    let name = format!("Mouse Master {}", update.latest_version.unwrap_or_default());
    Some(match update.phase {
        Phase::Ready => (format!("Restart: {name} is here"), Does::Update),
        Phase::Downloading => (format!("{name} is on its way, {:.0}%", update.progress * 100.0), Does::Nothing),
        Phase::Installing => (format!("{name} takes over…"), Does::Nothing),
        _ if update.available => (format!("Get {name}"), Does::Update),
        _ => (state.news.as_ref().map(|_| format!("What is new in {VERSION}"))?, Does::Open("news".into())),
    })
}

struct Symbol {
    shared: Arc<Shared>,
    seen: Seen,
}

impl Symbol {
    fn does(&self, what: Does) {
        let (shared, token) = (self.shared.clone(), token());
        tokio::spawn(async move {
            match what {
                Does::Nothing => {}
                Does::Open(show) => shared.executor.open_window(&show, token).await,
                Does::Pause(paused) => {
                    let general = json!({ "paused": paused }).as_object().cloned().unwrap_or_default();
                    shared.answer(Request::SetGeneral { general }).await;
                }
                // The window tells what went wrong.
                Does::Update => {
                    if !shared.answer(Request::InstallUpdate).await.ok {
                        shared.executor.open_window("settings", token).await;
                    }
                }
                Does::Quit => shared.quit.notify_one(),
            }
        });
    }
}

/// What the desktop hands out to whoever was just clicked on: with it the window may come to the front on Wayland. It
/// can arrive a moment after the click.
fn token() -> Option<String> {
    (0..10).find_map(|_| {
        ksni::current_xdg_activation_token().or_else(|| {
            tokio::task::block_in_place(|| std::thread::sleep(Duration::from_millis(1)));
            None
        })
    })
}

impl Tray for Symbol {
    fn id(&self) -> String {
        "io.github.burakgon.MouseMaster".into()
    }

    fn title(&self) -> String {
        "Mouse Master".into()
    }

    fn status(&self) -> Status {
        if self.seen.locked { Status::NeedsAttention } else { Status::Active }
    }

    fn icon_name(&self) -> String {
        if self.seen.paused { PAUSED } else { ICON }.into()
    }

    fn attention_icon_name(&self) -> String {
        self.icon_name()
    }

    fn tool_tip(&self) -> ToolTip {
        ToolTip { title: self.seen.tip.clone(), ..Default::default() }
    }

    fn activate(&mut self, _x: i32, _y: i32) {
        self.does(Does::Open(String::new()));
    }

    fn menu(&self) -> Vec<MenuItem<Self>> {
        let item = |(label, does): &(String, Does)| {
            let does = does.clone();
            StandardItem {
                // A single one would underline the letter after it.
                label: label.replace('_', "__"),
                enabled: does != Does::Nothing,
                activate: Box::new(move |symbol: &mut Symbol| symbol.does(does.clone())),
                ..Default::default()
            }
        };
        self.seen.menu.iter().map(|line| line.as_ref().map_or(MenuItem::Separator, |l| item(l).into())).collect()
    }
}

/// Keeps the symbol true, and there for as long as it is wanted.
pub async fn run(shared: Arc<Shared>, conn: zbus::Connection) {
    // `ksni` looks for it once and listens a moment later. Whoever came in between would never hear of the symbol.
    if let Err(e) = dbus::until(&conn, "org.kde.StatusNotifierWatcher", true).await {
        return debug!("there is no symbol in the tray: {e}");
    }
    let mut events = shared.events.subscribe();
    let (mut symbol, mut shown): (Option<ksni::Handle<Symbol>>, _) = (None, None);
    loop {
        let state = shared.state();
        let seen = state.config.general.show_menu_bar_icon.then(|| Seen::new(&state, |m| shared.called(m)));
        if seen != shown {
            shown = seen.clone();
            match (seen, symbol.take()) {
                (Some(seen), Some(there)) => {
                    there.update(|s| s.seen = seen).await;
                    symbol = Some(there);
                }
                (Some(seen), None) => {
                    let new = Symbol { shared: shared.clone(), seen };
                    let spawned = new.assume_sni_available(true).spawn().await;
                    symbol = spawned.inspect_err(|e| debug!("there is no symbol in the tray: {e}")).ok();
                }
                (None, there) => {
                    if let Some(there) = there {
                        there.shutdown().await;
                    }
                }
            }
        }
        loop {
            match events.recv().await {
                Ok(DaemonEvent::Changed) | Err(RecvError::Lagged(_)) => break,
                Ok(_) => {}
                Err(RecvError::Closed) => return,
            }
        }
        // Several changes go together.
        tokio::time::sleep(Duration::from_millis(100)).await;
        events = events.resubscribe();
    }
}
