//! X11, where every window manager says the same way which window is in front.

use std::collections::HashMap;
use std::error::Error;
use std::path::PathBuf;

use tokio::sync::oneshot;
use x11rb::connection::Connection;
use x11rb::properties::WmClass;
use x11rb::protocol::Event;
use x11rb::protocol::xproto::{AtomEnum, ChangeWindowAttributesAux, ConnectionExt, EventMask};
use x11rb::reexports::x11rb_protocol::parse_display::parse_display;
use x11rb::rust_connection::{DefaultStream, RustConnection};

type Result<T> = std::result::Result<T, Box<dyn Error + Send + Sync>>;
/// The variables of the session.
pub type Session = HashMap<String, String>;

/// Whether the session runs on X11. On Wayland there is a server as well, but it only knows about older apps.
pub fn runs(session: &Session) -> bool {
    let is_set = |name: &str| session.get(name).is_some_and(|v| !v.is_empty());
    is_set("DISPLAY")
        && match session.get("XDG_SESSION_TYPE").map(String::as_str) {
            Some("x11") => true,
            Some("wayland") => false,
            _ => !is_set("WAYLAND_DISPLAY"),
        }
}

/// Tells the class of the window in front, now and whenever it is another one, until the server goes away.
pub async fn follow(session: Session, tell: impl Fn(&str) + Send + 'static) -> Result<()> {
    let (done, ended) = oneshot::channel();
    // Waiting for the server blocks.
    std::thread::Builder::new().name("x11".into()).spawn(move || done.send(listen(&session, tell)))?;
    ended.await?
}

fn listen(session: &Session, tell: impl Fn(&str)) -> Result<()> {
    let (conn, screen) = connect(session)?;
    let root = conn.setup().roots.get(screen).ok_or("there is no such screen")?.root;
    let active = conn.intern_atom(false, b"_NET_ACTIVE_WINDOW")?.reply()?.atom;
    let changes = ChangeWindowAttributesAux::new().event_mask(EventMask::PROPERTY_CHANGE);
    conn.change_window_attributes(root, &changes)?.check()?;
    loop {
        let property = conn.get_property(false, root, active, AtomEnum::WINDOW, 0, 1)?.reply()?;
        let window = property.value32().and_then(|mut v| v.next()).unwrap_or_default();
        // It may be closed by now, and the desktop itself has none.
        let class = WmClass::get(&conn, window)?.reply().ok().flatten();
        tell(&class.map(|c| String::from_utf8_lossy(c.class()).into_owned()).unwrap_or_default());
        while !matches!(conn.wait_for_event()?, Event::PropertyNotify(e) if e.atom == active) {}
    }
}

fn connect(session: &Session) -> Result<(RustConnection, usize)> {
    let display = parse_display(session.get("DISPLAY").map(String::as_str))?;
    let mut found = display.connect_instruction().filter_map(|a| DefaultStream::connect(&a).ok());
    let (stream, _) = found.next().ok_or("nobody is there")?;
    let (name, data) = cookie(session, display.display).unwrap_or_default();
    let screen = display.screen.into();
    Ok((RustConnection::connect_to_stream_with_auth_info(stream, screen, name, data)?, screen))
}

/// What the server may want to see, by its name. The library would only look where our own environment says, and that is
/// often older than the session.
fn cookie(session: &Session, display: u16) -> Option<(Vec<u8>, Vec<u8>)> {
    let said = session.get("XAUTHORITY").map(PathBuf::from);
    let file = std::fs::read(said.or_else(|| Some(dirs::home_dir()?.join(".Xauthority")))?).ok()?;
    let host = std::fs::read("/proc/sys/kernel/hostname").ok()?;
    let mut rest = &file[..];
    loop {
        // Everything but the family has its length in front of it.
        let family = rest.split_off(..2)?;
        let mut next = || {
            let length = u16::from_be_bytes(rest.split_off(..2)?.try_into().ok()?);
            rest.split_off(..length.into())
        };
        let (address, number, name, data) = (next()?, next()?, next()?, next()?);
        // Of any computer, or of this one.
        let is_here = family == [0xFF, 0xFF] || (family == [1, 0] && address == host.trim_ascii_end());
        if is_here && (number.is_empty() || number == display.to_string().as_bytes()) {
            return Some((name.into(), data.into()));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session(variables: &[(&str, &str)]) -> Session {
        variables.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
    }

    #[test]
    fn only_where_it_runs_the_session() {
        let runs = |variables: &[(&str, &str)]| runs(&session(variables));
        let (x, wayland) = (("DISPLAY", ":0"), ("WAYLAND_DISPLAY", "wayland-0"));
        assert!(runs(&[x, ("XDG_SESSION_TYPE", "x11")]) && runs(&[x, ("XDG_SESSION_TYPE", "tty")]) && runs(&[x]));
        assert!(!runs(&[x, wayland]) && !runs(&[x, ("XDG_SESSION_TYPE", "wayland")]) && !runs(&[]));
    }

    #[test]
    fn the_cookie_of_this_display() {
        let entry = |family: u16, address: &[u8], number: &str, data: &[u8]| {
            let mut bytes = family.to_be_bytes().to_vec();
            for part in [address, number.as_bytes(), b"MIT-MAGIC-COOKIE-1", data] {
                bytes.extend((part.len() as u16).to_be_bytes());
                bytes.extend(part);
            }
            bytes
        };
        let host = std::fs::read("/proc/sys/kernel/hostname").unwrap();
        let mut file = tempfile::NamedTempFile::new().unwrap();
        let entries = [
            entry(256, b"another computer", "1", b"no"),
            entry(256, host.trim_ascii_end(), "0", b"zero"),
            entry(65535, b"", "", b"any"),
        ];
        std::io::Write::write_all(&mut file, &entries.concat()).unwrap();
        let session = session(&[("XAUTHORITY", file.path().to_str().unwrap())]);
        assert_eq!(cookie(&session, 0).unwrap().1, b"zero");
        assert_eq!(cookie(&session, 1).unwrap(), (b"MIT-MAGIC-COOKIE-1".to_vec(), b"any".to_vec()));
    }
}
