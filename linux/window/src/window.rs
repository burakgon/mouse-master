//! The one window, and how it is reached from outside.

use std::{
    env, fs,
    path::{Path, PathBuf},
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering::Relaxed},
    },
    time::Duration,
};

use gtk::{gdk, gio, glib, prelude::*};
use serde_json::{Value, json};
use start::{File, VERSION, open as other, outside};
use tauri::{
    AppHandle, LogicalSize, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, webview::Color,
};

use crate::{
    graphics::{on_wayland, page, webkit},
    title,
};

/// The ground of the page, `--night` in ui/src/style.css: it is seen until the page is there.
const NIGHT: Color = Color(11, 11, 11, 255);

/// What the page is to show once it is there.
static SHOW: Mutex<Option<String>> = Mutex::new(None);

pub fn open(app: &AppHandle, show: Option<String>) -> tauri::Result<WebviewWindow> {
    *SHOW.lock().unwrap() = show;
    let (size, maximized) = last_time();
    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App(page().into()))
        .title("Mouse Master")
        .inner_size(size.width, size.height)
        .min_inner_size(640.0, 600.0)
        // Many a screen is smaller than that, with large text chosen for example.
        .prevent_overflow_with_margin(LogicalSize::new(24.0, 24.0))
        .center()
        .maximized(maximized)
        .theme(Some(tauri::Theme::Dark))
        .background_color(NIGHT)
        // It keeps nothing of its own: the settings are the service's.
        .data_directory(start::while_it_runs().join("web"))
        // It is dark from the first moment, and has no other way to say that it can be seen: WebKit doesn't draw for a
        // window that isn't there.
        .visible(false)
        .build()?;
    dress(&window)?;
    window.show()?;
    let seen = window.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Focused(active) => tell_state(&seen, Some(*active)),
        WindowEvent::Resized(_) => tell_state(&seen, None),
        WindowEvent::CloseRequested { .. } => keep(&seen),
        _ => {}
    });
    Ok(window)
}

fn dress(window: &WebviewWindow) -> tauri::Result<()> {
    let gtk = window.gtk_window()?;
    title::put_on(&gtk);
    // On X11 a window brings its icon along: this way in every size, and not only in one.
    if gtk::IconTheme::default().is_some_and(|t| t.has_icon(start::ID)) {
        gtk.set_icon_name(Some(start::ID));
    }
    window.with_webview(|view| {
        use webkit2gtk::{ContextMenuExt, HitTestResultExt, SettingsExt, WebViewExt};
        if let Some(settings) = WebViewExt::settings(&view.inner()) {
            settings.set_enable_webaudio(plays_sound());
            // Whatever goes wrong in the page is said where everything else is said.
            settings.set_enable_write_console_messages_to_stdout(true);
        }
        // A menu to go back or to load the page again has no meaning here. The one to copy and paste has.
        view.inner().connect_context_menu(|_, menu, _, at| {
            if !at.context_is_editable() {
                menu.remove_all();
            }
            !at.context_is_editable()
        });
    })
}

/// WebKit leaves that to parts of GStreamer, which don't come along and which not every computer has.
fn plays_sound() -> bool {
    let Ok(maps) = fs::read_to_string("/proc/self/maps") else { return false };
    let library = maps.lines().filter_map(|l| l.split_whitespace().nth(5)).find(|p| p.contains("/libgstreamer-1.0.so"));
    let Some(dir) = library.and_then(|p| Path::new(p).parent()) else { return false };
    let has = |name: &str| dir.join(format!("gstreamer-1.0/libgst{name}.so")).exists();
    ["app", "audioconvert", "audioresample", "autodetect"].iter().all(|part| has(part))
        && ["pulseaudio", "pipewire", "alsa"].iter().any(|out| has(out))
}

/// The page is there, and hears what it is told.
pub fn is_ready(window: &WebviewWindow) {
    let (major, minor, micro) = webkit();
    let paths = env::var_os("LD_LIBRARY_PATH").unwrap_or_default();
    let whose = if env::split_paths(&paths).any(|p| p.starts_with(start::while_it_runs())) {
        "from the file"
    } else {
        "of this system"
    };
    eprintln!(
        "The page is there after {} ms, with WebKit {major}.{minor}.{micro} {whose}.",
        since_the_start().as_millis()
    );
    if let Some(name) = SHOW.lock().unwrap().take() {
        tell(window, &[json!({ "event": "show", "name": name })]);
    }
}

/// Messages of `contract/types.ts` for the page.
pub fn tell(window: &WebviewWindow, messages: &[Value]) {
    if messages.is_empty() {
        return;
    }
    let messages: String = messages.iter().map(|m| format!("window.__mm({m});")).collect();
    if let Err(e) = window.eval(format!("if (window.__mm) {{ {messages} }}")) {
        eprintln!("The page can't be told: {e}");
    }
}

fn tell_state(window: &WebviewWindow, active: Option<bool>) {
    static LAST: Mutex<Option<(bool, bool)>> = Mutex::new(None);
    let visible = !window.is_minimized().unwrap_or(false);
    let active = visible && active.unwrap_or_else(|| window.is_focused().unwrap_or(false));
    if LAST.lock().unwrap().replace((active, visible)) != Some((active, visible)) {
        tell(window, &[json!({ "event": "window", "active": active, "visible": visible })]);
    }
}

pub fn zoom(window: &WebviewWindow) -> tauri::Result<()> {
    if window.is_maximized()? { window.unmaximize() } else { window.maximize() }
}

/// Opens a page in the browser, which comes to the front.
pub async fn browse(window: &WebviewWindow, url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Only pages of the web can be opened.".into());
    }
    on_main(window, move || {
        let context = gdk::Display::default().and_then(|d| d.app_launch_context());
        if let Some(context) = &context {
            for (name, value) in outside::changes() {
                match value {
                    Some(value) => context.setenv(name, value),
                    None => context.unsetenv(name),
                }
            }
        }
        gio::AppInfo::launch_default_for_uri(&url, context.as_ref())
            .map_err(|_| "This computer doesn’t say which browser it uses.".to_string())
    })
    .await
    .unwrap_or_else(|| Err("The window is gone.".into()))
}

/// GTK is only spoken to from the thread that has the window.
pub async fn on_main<T: Send + 'static>(
    window: &WebviewWindow,
    does: impl FnOnce() -> T + Send + 'static,
) -> Option<T> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    window.run_on_main_thread(move || drop(tx.send(does()))).ok()?;
    rx.await.ok()
}

/// Since somebody has opened the file: it is the same process all the way.
fn since_the_start() -> Duration {
    let start = || {
        let stat = fs::read_to_string("/proc/self/stat").ok()?;
        // The name of the program is in brackets, and may have anything in it.
        let started: u64 = stat.rsplit_once(") ")?.1.split(' ').nth(19)?.parse().ok()?;
        Some(Duration::from_millis(started * 1000 / rustix::param::clock_ticks_per_second()))
    };
    let now = rustix::time::clock_gettime(rustix::time::ClockId::Boottime);
    Duration::new(now.tv_sec as u64, now.tv_nsec as u32).saturating_sub(start().unwrap_or_default())
}

// How large it was the last time ---------------------------------------------------------------------------------------------------------

fn kept() -> Option<PathBuf> {
    Some(start::settle::Places::new()?.window())
}

fn last_time() -> (LogicalSize<f64>, bool) {
    let kept = kept().and_then(|f| fs::read_to_string(f).ok()).unwrap_or_default();
    let mut words = kept.split_whitespace();
    let mut number = || words.next()?.parse::<f64>().ok().filter(|n| (600.0..8000.0).contains(n));
    let size = number().zip(number()).map_or(LogicalSize::new(1120.0, 760.0), |(w, h)| LogicalSize::new(w, h));
    (size, words.next() == Some("maximized"))
}

fn keep(window: &WebviewWindow) {
    let maximized = window.is_maximized().unwrap_or(false);
    let size = if maximized {
        last_time().0
    } else {
        let (Ok(size), Ok(scale)) = (window.inner_size(), window.scale_factor()) else { return };
        size.to_logical(scale)
    };
    if let Some(file) = kept() {
        let _ = file.parent().map(fs::create_dir_all);
        let _ = fs::write(
            file,
            format!("{} {}{}", size.width.round(), size.height.round(), if maximized { " maximized" } else { "" }),
        );
    }
}

// From outside ---------------------------------------------------------------------------------------------------------------------------

struct Door {
    window: WebviewWindow,
    /// The next one that comes takes over, whichever version it is.
    makes_room: AtomicBool,
}

#[zbus::interface(name = "io.github.burakgon.MouseMaster.Window1")]
impl Door {
    /// Somebody has opened Mouse Master again. If that is a newer one, this one makes room and answers with `false`.
    fn show(&self, name: String, token: String, version: String) -> bool {
        if self.makes_room.load(Relaxed) || other::is_newer(&version, VERSION) {
            self.leave();
            return false;
        }
        if !name.is_empty() {
            tell(&self.window, &[json!({ "event": "show", "name": name })]);
        }
        let window = self.window.clone();
        let _ = self.window.run_on_main_thread(move || come_forward(&window, &token));
        true
    }

    fn leave(&self) {
        keep(&self.window);
        let app = self.window.app_handle().clone();
        // After it has answered.
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(30)).await;
            app.exit(0);
        });
    }

    /// There is another version where this one was started from. It looks for this one before it opens a window.
    fn renew(&self) {
        self.makes_room.store(true, Relaxed);
        let started = File::this().is_some_and(|this| outside::command(this.file).spawn().is_ok());
        if !started {
            eprintln!("The new version can't be started.");
            self.makes_room.store(false, Relaxed);
        }
    }
}

/// The session bus. The window can be reached there before anybody can see its name: a call that came in between would get
/// lost.
pub async fn bus(window: &WebviewWindow) -> zbus::Result<zbus::Connection> {
    let door = Door { window: window.clone(), makes_room: AtomicBool::new(false) };
    zbus::connection::Builder::session()?.serve_at(other::PATH, door)?.build().await
}

/// Whether this is the only window. If not, the other one comes to the front, and this one goes.
pub async fn be_the_only_one(window: &WebviewWindow, bus: &zbus::Connection) -> bool {
    use zbus::fdo::{RequestNameFlags, RequestNameReply};
    match bus.request_name_with_flags(other::NAME, RequestNameFlags::DoNotQueue.into()).await {
        Ok(RequestNameReply::PrimaryOwner | RequestNameReply::AlreadyOwner) => true,
        // Both have been started in the same moment.
        Ok(_) | Err(zbus::Error::NameTaken) => {
            let with = ("", "", VERSION);
            let shown = bus.call_method(Some(other::NAME), other::PATH, Some(other::INTERFACE), "Show", &with);
            let _ = tokio::time::timeout(other::PATIENCE, shown).await;
            window.app_handle().exit(0);
            false
        }
        Err(_) => true,
    }
}

/// `token`: what the desktop hands out to whoever somebody has just clicked on. On Wayland nobody comes to the front
/// without it.
fn come_forward(window: &WebviewWindow, token: &str) {
    let Ok(window) = window.gtk_window() else { return };
    if !token.is_empty() {
        if on_wayland() {
            use glib::translate::ToGlibPtr;
            if let Some(display) = gdk::Display::default() {
                // SAFETY: on Wayland the display is one of this kind, and the text is copied.
                unsafe {
                    gdk_wayland_sys::gdk_wayland_display_set_startup_notification_id(
                        display.as_ptr().cast(),
                        token.to_glib_none().0,
                    )
                };
            }
        } else {
            window.set_startup_id(token);
        }
    }
    window.present();
}
