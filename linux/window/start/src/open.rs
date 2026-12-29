//! There is one window at a time. It can be reached on the session bus.

use std::{
    env,
    thread::sleep,
    time::{Duration, Instant},
};

use zbus::{
    blocking::{Connection, connection::Builder},
    names::BusName,
};

use crate::VERSION;

pub const NAME: &str = "io.github.burakgon.MouseMaster.Window";
pub const PATH: &str = "/io/github/burakgon/MouseMaster/Window";
pub const INTERFACE: &str = "io.github.burakgon.MouseMaster.Window1";
pub const PATIENCE: Duration = Duration::from_secs(3);

/// Whoever is asked here answers at once. Nobody waits for ever for a call that got lost.
pub fn bus() -> zbus::Result<Connection> {
    Builder::session()?.method_timeout(PATIENCE).build()
}

/// Shows the window that is open. `false`: there is none, or it was an older one, which has made room.
pub fn show(bus: &Connection, name: &str) -> bool {
    // What the desktop has given to this one lets the other come to the front.
    let token = env::var("XDG_ACTIVATION_TOKEN").or_else(|_| env::var("DESKTOP_STARTUP_ID")).unwrap_or_default();
    let shown = tell(bus, "Show", &(name, token, VERSION)).and_then(|m| m.body().deserialize::<bool>().ok());
    if shown == Some(false) {
        gone(bus, NAME, Duration::from_secs(5));
    }
    shown == Some(true)
}

/// The window that is open closes.
pub fn leave(bus: &Connection) {
    if tell(bus, "Leave", &()).is_some() {
        gone(bus, NAME, Duration::from_secs(5));
    }
}

/// The window that is open closes, and comes back from the file that is there now.
pub fn renew(bus: &Connection) {
    tell(bus, "Renew", &());
}

/// "2.10.0" is newer than "2.9.1".
pub fn is_newer(one: &str, than: &str) -> bool {
    let parts = |v: &str| v.split(['.', '-', '+']).map(|p| p.parse::<u64>().unwrap_or(0)).take(3).collect::<Vec<_>>();
    parts(one) > parts(than)
}

fn tell(
    bus: &Connection,
    what: &str,
    with: &(impl zbus::export::serde::Serialize + zbus::zvariant::DynamicType),
) -> Option<zbus::Message> {
    bus.call_method(Some(NAME), PATH, Some(INTERFACE), what, with).ok()
}

/// Waits until nobody has this name any more.
pub fn gone(bus: &Connection, name: &str, most: Duration) -> bool {
    let since = Instant::now();
    while owner(bus, name).is_some() {
        if since.elapsed() > most {
            return false;
        }
        sleep(Duration::from_millis(20));
    }
    true
}

/// The process that has this name.
pub fn owner(bus: &Connection, name: &str) -> Option<u32> {
    let desk = zbus::blocking::fdo::DBusProxy::new(bus).ok()?;
    desk.get_connection_unix_process_id(BusName::try_from(name).ok()?).ok()
}
