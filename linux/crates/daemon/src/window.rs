//! Tracking the focused application, for per-application profiles.
//!
//! Wayland deliberately hides this from ordinary clients, so each compositor
//! needs its own backend:
//!
//! * KDE Plasma: a tiny KWin script reports activations back over D-Bus,
//! * Hyprland: the event socket (`activewindow>>class,title`),
//! * Sway: i3 IPC window events.
//!
//! X11 hides nothing (see `x11`). GNOME on Wayland tells nobody.

use std::sync::Arc;
use std::time::{Duration, Instant};

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::watch;
use tracing::{debug, info, warn};

use crate::apps::Apps;
use crate::dbus::{BUS_NAME, OBJECT_PATH, TRACKER_INTERFACE};
use crate::env::{self, Desktop};
use crate::hyprland;
use crate::x11;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ActiveApp {
    /// Wayland app id, X11 class or KWin resource class.
    pub app_id: String,
    /// Desktop file id, when known.
    pub desktop_file: String,
    /// What it calls itself.
    pub name: String,
}

impl ActiveApp {
    pub fn new(app_id: &str, desktop_file: &str) -> ActiveApp {
        ActiveApp { app_id: app_id.into(), desktop_file: desktop_file.into(), name: String::new() }
    }

    /// Case insensitive match against the app id or desktop file id. A pattern
    /// also matches the last component of a reverse DNS id, so `firefox`
    /// matches `org.mozilla.firefox`.
    pub fn matches(&self, pattern: &str) -> bool {
        let pattern = pattern.trim().trim_end_matches(".desktop").to_ascii_lowercase();
        if pattern.is_empty() {
            return false;
        }
        [&self.app_id, &self.desktop_file].iter().any(|candidate| {
            let c = candidate.trim_end_matches(".desktop").to_ascii_lowercase();
            !c.is_empty()
                && (c == pattern
                    || c.rsplit('.').next() == Some(pattern.as_str())
                    || pattern.rsplit('.').next() == Some(c.as_str()))
        })
    }
}

const KWIN_SCRIPT_NAME: &str = "mouse-master-window-tracker";

fn kwin_script() -> String {
    format!(
        r#"// Reports the active window to Mouse Master. Installed and removed automatically.
function report(w) {{
    callDBus("{BUS_NAME}", "{OBJECT_PATH}", "{TRACKER_INTERFACE}", "Activated",
        w ? String(w.resourceClass || "") : "",
        w ? String(w.desktopFileName || "") : "");
}}
if (workspace.windowActivated) {{
    workspace.windowActivated.connect(report);
    report(workspace.activeWindow);
}} else {{
    workspace.clientActivated.connect(report);
    report(workspace.activeClient);
}}
"#
    )
}

async fn kwin_load_script(conn: &zbus::Connection) -> zbus::Result<()> {
    let dir = env::runtime_dir().join("mouse-master");
    let _ = std::fs::create_dir_all(&dir);
    let path = dir.join("kwin-window-tracker.js");
    std::fs::write(&path, kwin_script()).map_err(|e| zbus::Error::Failure(e.to_string()))?;
    let scripting = |method: &'static str| (Some("org.kde.KWin"), "/Scripting", Some("org.kde.kwin.Scripting"), method);
    let (dest, path_s, iface, _) = scripting("unloadScript");
    let _ = conn.call_method(dest, path_s, iface, "unloadScript", &(KWIN_SCRIPT_NAME,)).await;
    let reply = conn
        .call_method(dest, path_s, iface, "loadScript", &(path.to_string_lossy().as_ref(), KWIN_SCRIPT_NAME))
        .await?;
    let id: i32 = reply.body().deserialize()?;
    if id < 0 {
        return Err(zbus::Error::Failure("KWin refused to load the script".into()));
    }
    // Plasma 6 exposes scripts at /Scripting/Script<id>; Plasma 5 at /<id>.
    for script_path in [format!("/Scripting/Script{id}"), format!("/{id}")] {
        let ok = conn.call_method(dest, script_path.as_str(), Some("org.kde.kwin.Script"), "run", &()).await.is_ok();
        if ok {
            info!("KWin window tracker loaded");
            return Ok(());
        }
    }
    // Fall back to starting all loaded scripts.
    conn.call_method(dest, path_s, iface, "start", &()).await?;
    info!("KWin window tracker loaded");
    Ok(())
}

pub async fn kwin_unload_script(conn: &zbus::Connection) {
    let _ = conn
        .call_method(
            Some("org.kde.KWin"),
            "/Scripting",
            Some("org.kde.kwin.Scripting"),
            "unloadScript",
            &(KWIN_SCRIPT_NAME,),
        )
        .await;
}

/// Runs the tracker for whatever desktop is active, re-detecting when the
/// backend goes away (compositor restart, user switching sessions).
/// `follows`: whether there is one.
pub async fn run(
    conn: zbus::Connection,
    desktop_tx: watch::Sender<Desktop>,
    app_tx: watch::Sender<ActiveApp>,
    follows: Arc<watch::Sender<bool>>,
) {
    let started = Instant::now();
    loop {
        let desktop = env::detect(&conn).await;
        desktop_tx.send_if_modified(|d| {
            if *d != desktop {
                info!("desktop: {}", desktop.name());
                *d = desktop;
                true
            } else {
                false
            }
        });
        let does = |now: bool| follows.send_if_modified(|before| std::mem::replace(before, now) != now);
        if !matches!(desktop, Desktop::Gnome | Desktop::Other) {
            does(true);
        }
        match desktop {
            Desktop::Kde => {
                if let Err(e) = kwin_load_script(&conn).await {
                    warn!("could not load the KWin window tracker: {e}");
                    tokio::time::sleep(Duration::from_secs(10)).await;
                    continue;
                }
                // Activations arrive through D-Bus; wait until KWin goes away.
                wait_name_vanished(&conn, "org.kde.KWin").await;
            }
            Desktop::Hyprland => {
                if let Err(e) = hyprland_events(&app_tx).await {
                    debug!("hyprland event socket closed: {e}");
                }
            }
            Desktop::Sway => {
                if let Err(e) = sway_events(&conn, &app_tx).await {
                    debug!("sway IPC closed: {e}");
                }
            }
            Desktop::Gnome | Desktop::Other => {
                let session = env::session_environment(Some(&conn)).await;
                if !x11::runs(&session) {
                    does(false);
                    // The service is often there before the session is.
                    let soon = started.elapsed() < Duration::from_secs(120);
                    tokio::time::sleep(Duration::from_secs(if soon { 2 } else { 30 })).await;
                    continue;
                }
                let (to, follows) = (app_tx.clone(), follows.clone());
                let ended = x11::follow(session, move |class| {
                    follows.send_if_modified(|before| !std::mem::replace(before, true));
                    tell(&to, ActiveApp::new(class, ""));
                });
                if let Err(e) = ended.await {
                    debug!("the X server doesn't say which app is in front: {e}");
                }
                does(false);
            }
        }
        // Whoever has said it has gone.
        tell(&app_tx, ActiveApp::default());
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}

/// Another app is in front, or the same one still.
fn tell(to: &watch::Sender<ActiveApp>, app: ActiveApp) {
    to.send_if_modified(|current| {
        let is_new = *current != app;
        *current = app;
        is_new
    });
}

/// Finds out what the app in front is called, and hands it on.
pub async fn name(mut from: watch::Receiver<ActiveApp>, to: watch::Sender<ActiveApp>) {
    let mut apps = Apps::default();
    while from.changed().await.is_ok() {
        let app = from.borrow_and_update().clone();
        let named = tokio::task::spawn_blocking(move || {
            let named = apps.name(app);
            (apps, named)
        });
        let Ok((kept, app)) = named.await else { return };
        apps = kept;
        debug!("in front: {} ({})", app.name, app.app_id);
        to.send_if_modified(|current| std::mem::replace(current, app.clone()) != app);
    }
}

async fn wait_name_vanished(conn: &zbus::Connection, name: &str) {
    use futures::StreamExt;
    let Ok(proxy) = zbus::fdo::DBusProxy::new(conn).await else { return };
    let Ok(mut changes) = proxy.receive_name_owner_changed().await else { return };
    while let Some(signal) = changes.next().await {
        if let Ok(args) = signal.args()
            && args.name().as_str() == name
            && args.new_owner().is_none()
        {
            return;
        }
    }
}

async fn hyprland_events(app_tx: &watch::Sender<ActiveApp>) -> std::io::Result<()> {
    let instance = hyprland::Instance::find().ok_or_else(|| std::io::Error::other("no Hyprland instance"))?;
    // Initial state.
    if let Ok(json) = instance.request("j/activewindow").await
        && let Ok(v) = serde_json::from_str::<serde_json::Value>(&json)
    {
        tell(app_tx, ActiveApp::new(v["class"].as_str().unwrap_or_default(), ""));
    }
    let mut lines = instance.events().await?;
    info!("Hyprland window tracker connected");
    while let Some(line) = lines.next_line().await? {
        if let Some(data) = line.strip_prefix("activewindow>>") {
            tell(app_tx, ActiveApp::new(data.split(',').next().unwrap_or_default(), ""));
        }
    }
    Ok(())
}

async fn sway_events(conn: &zbus::Connection, app_tx: &watch::Sender<ActiveApp>) -> std::io::Result<()> {
    let socket = env::session_environment(Some(conn)).await.remove("SWAYSOCK");
    let path = socket.ok_or_else(|| std::io::Error::other("SWAYSOCK not set"))?;
    let mut stream = tokio::net::UnixStream::connect(path).await?;
    async fn send(stream: &mut tokio::net::UnixStream, kind: u32, payload: &str) -> std::io::Result<()> {
        let mut msg = b"i3-ipc".to_vec();
        msg.extend_from_slice(&(payload.len() as u32).to_ne_bytes());
        msg.extend_from_slice(&kind.to_ne_bytes());
        msg.extend_from_slice(payload.as_bytes());
        stream.write_all(&msg).await
    }
    send(&mut stream, 2, r#"["window"]"#).await?;
    info!("Sway window tracker connected");
    loop {
        let mut header = [0u8; 14];
        stream.read_exact(&mut header).await?;
        let len = u32::from_ne_bytes(header[6..10].try_into().unwrap()) as usize;
        let kind = u32::from_ne_bytes(header[10..14].try_into().unwrap());
        let mut payload = vec![0u8; len];
        stream.read_exact(&mut payload).await?;
        if kind != 0x8000_0003 {
            continue;
        }
        let Ok(v) = serde_json::from_slice::<serde_json::Value>(&payload) else { continue };
        if v["change"] != "focus" {
            continue;
        }
        let c = &v["container"];
        let app_id = c["app_id"].as_str().or_else(|| c["window_properties"]["class"].as_str()).unwrap_or_default();
        tell(app_tx, ActiveApp::new(app_id, ""));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matching() {
        let app = ActiveApp::new("org.mozilla.firefox", "firefox");
        assert!(app.matches("firefox"));
        assert!(app.matches("Firefox.desktop"));
        assert!(app.matches("org.mozilla.firefox"));
        assert!(!app.matches("fire"));
        let kde = ActiveApp::new("dolphin", "org.kde.dolphin");
        assert!(kde.matches("org.kde.dolphin.desktop"));
        assert!(kde.matches("dolphin"));
        assert!(!ActiveApp::default().matches(""));
    }
}
