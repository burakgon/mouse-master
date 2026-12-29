//! What has to be outside of the file: the service, so that it runs without the window, and what makes the desktop know
//! Mouse Master. All of it belongs to the user, and nobody is asked for anything.

use std::{
    env, fs, io,
    os::unix::fs::MetadataExt,
    path::{Path, PathBuf},
    process::Stdio,
    thread::sleep,
    time::{Duration, Instant},
};

use mouse_master_update::{data, note, put};
use zbus::blocking::{Connection, fdo::DBusProxy};

use crate::{File, ID, VERSION, open, outside};

const UNIT: &str = "mouse-master.service";
/// The name of the service on the session bus.
pub const SERVICE: &str = "io.github.burakgon.MouseMaster.Daemon";

/// Where everything goes.
pub struct Places {
    data: PathBuf,
    config: PathBuf,
    /// What isn't worth keeping without the program: how large the window was, and which mice there have been.
    state: PathBuf,
    /// Programs that are started by their names.
    bin: PathBuf,
}

impl Places {
    pub fn new() -> Option<Places> {
        let home = PathBuf::from(env::var_os("HOME")?);
        let chosen = |name: &str, usual: &str| {
            env::var_os(name).map(PathBuf::from).filter(|p| p.is_absolute()).unwrap_or_else(|| home.join(usual))
        };
        Some(Places {
            data: data()?,
            config: chosen("XDG_CONFIG_HOME", ".config"),
            state: chosen("XDG_STATE_HOME", ".local/state").join("mouse-master"),
            bin: home.join(".local/bin"),
        })
    }

    /// Where the file itself goes.
    pub fn file(&self) -> PathBuf {
        self.bin.join("mouse-master")
    }
    /// How large the window was.
    pub fn window(&self) -> PathBuf {
        self.state.join("window")
    }
    fn tool(&self) -> PathBuf {
        self.bin.join("mouse-masterctl")
    }
    fn service(&self) -> PathBuf {
        self.data.join("mouse-master/bin/mouse-masterd")
    }
    fn unit(&self) -> PathBuf {
        self.data.join("systemd/user").join(UNIT)
    }
    fn on_the_bus(&self) -> PathBuf {
        self.data.join(format!("dbus-1/services/{SERVICE}.service"))
    }
    fn entry(&self) -> PathBuf {
        self.data.join(format!("applications/{ID}.desktop"))
    }
    fn icons(&self) -> [(PathBuf, &'static [u8]); 11] {
        let place = |size: &str, name: &str| self.data.join(format!("icons/hicolor/{size}/apps/{ID}{name}"));
        macro_rules! icon {
            ($size:literal) => {
                (
                    place(concat!($size, "x", $size), ".png"),
                    include_bytes!(concat!("../../../data/icons/", $size, ".png")).as_slice(),
                )
            };
            // Those of the tray, which the desktop draws in the colour of its panel.
            ($size:literal, $name:literal) => {
                (
                    place($size, concat!("-", $name, ".svg")),
                    include_bytes!(concat!("../../../data/icons/", $name, ".svg")).as_slice(),
                )
            };
        }
        [
            icon!(16),
            icon!(22),
            icon!(24),
            icon!(32),
            icon!(48),
            icon!(64),
            icon!(128),
            icon!(256),
            icon!(512),
            icon!("symbolic", "symbolic"),
            icon!("symbolic", "paused-symbolic"),
        ]
    }
    /// The one of 0.1.0. It would be taken wherever none of the others has the right size.
    fn icon_before(&self) -> PathBuf {
        self.data.join(format!("icons/hicolor/scalable/apps/{ID}.svg"))
    }
    /// Starts the service at login: a link that systemd makes, or an entry where there is no systemd.
    fn at_login(&self) -> PathBuf {
        if has_systemd() { self.config.join("systemd/user/default.target.wants").join(UNIT) } else { self.autostart() }
    }
    fn autostart(&self) -> PathBuf {
        self.config.join(format!("autostart/{ID}.desktop"))
    }
    /// Says which file has settled in.
    fn settled(&self) -> PathBuf {
        self.data.join("mouse-master/settled")
    }
}

/// This version, and this very file: one that was built anew has the same version.
fn mark(file: &Path) -> io::Result<String> {
    let known = fs::metadata(file)?;
    Ok(format!("{VERSION} {} {}.{}", known.len(), known.mtime(), known.mtime_nsec()))
}

/// Whether there is something to do for `settle`.
pub fn is_settled(this: &File, places: &Places) -> bool {
    let mark = mark(&this.file).ok();
    mark.is_some()
        && mark == fs::read_to_string(places.settled()).ok()
        && [places.service(), places.unit(), places.entry()].iter().all(|p| p.exists())
}

/// Puts everything where it belongs and has the service of this file run. If that doesn't work, it is as it was before.
pub fn settle(this: &File, places: &Places, bus: Option<&Connection>) -> io::Result<()> {
    let first = !places.settled().exists();
    let mut changes = Changes::default();
    let done = put_all(this, places, &mut changes).and_then(|()| {
        if start(places, bus, first) { Ok(()) } else { Err(io::Error::other("its service doesn't start")) }
    });
    if let Err(e) = done {
        changes.undo();
        start(places, bus, false);
        return Err(e);
    }
    put(&places.settled(), 0o644, |f| io::Write::write_all(f, mark(&this.file)?.as_bytes()))
}

fn put_all(this: &File, places: &Places, changes: &mut Changes) -> io::Result<()> {
    let programs = this.inside.join("usr/bin");
    let service = places.service();
    changes.put(&service, 0o755, &fs::read(programs.join("mouse-masterd"))?)?;
    changes.put(&places.tool(), 0o755, &fs::read(programs.join("mouse-masterctl"))?)?;
    let unit = include_str!("../../../data/systemd/mouse-master.service").replace("@service@", &quoted(&service, "%"));
    changes.put(&places.unit(), 0o644, unit.as_bytes())?;
    let mut on_the_bus = include_str!("../../../data/dbus/io.github.burakgon.MouseMaster.Daemon.service")
        .replace("@service@", &quoted(&service, ""));
    if !has_systemd() {
        on_the_bus =
            on_the_bus.lines().filter(|l| !l.starts_with("SystemdService=")).map(|l| format!("{l}\n")).collect();
    }
    changes.put(&places.on_the_bus(), 0o644, on_the_bus.as_bytes())?;
    let mut new = false;
    for (place, icon) in places.icons() {
        new |= changes.put(&place, 0o644, icon)?;
    }
    changes.put(&places.entry(), 0o644, entry(&this.file).as_bytes())?;
    let _ = fs::remove_file(places.icon_before());
    if new {
        tell_kde();
    }
    note(Some(&this.file))
}

/// No service runs, whoever has started it, and what is in place now is known.
fn stop(bus: Option<&Connection>) {
    if has_systemd() {
        systemctl(&["daemon-reload"]);
        systemctl(&["stop", UNIT]);
    }
    let Some(bus) = bus else { return };
    if let Ok(desk) = DBusProxy::new(bus) {
        let _ = desk.reload_config();
    }
    // One that was started by hand, or where there is no systemd.
    if let Some(other) = open::owner(bus, SERVICE).and_then(|p| rustix::process::Pid::from_raw(p as i32)) {
        let _ = rustix::process::kill_process(other, rustix::process::Signal::TERM);
        open::gone(bus, SERVICE, Duration::from_secs(5));
    }
}

/// Has the service that is in place now run, and no other one.
fn start(places: &Places, bus: Option<&Connection>, first: bool) -> bool {
    stop(bus);
    if !places.service().exists() {
        // There may be one of the system's from before.
        return has_systemd() && systemctl(&["start", UNIT]);
    }
    if first {
        let _ = at_login(places, true);
    }
    if has_systemd() {
        systemctl(&["reset-failed", UNIT]);
        return systemctl(&["restart", UNIT]);
    }
    let mut service = outside::command(places.service());
    let Ok(_) = std::os::unix::process::CommandExt::process_group(quiet(&mut service), 0).spawn() else { return false };
    let Some(bus) = bus else { return true };
    let since = Instant::now();
    while open::owner(bus, SERVICE).is_none() {
        if since.elapsed() > Duration::from_secs(5) {
            return false;
        }
        sleep(Duration::from_millis(20));
    }
    true
}

/// Whether the service starts at login.
pub fn starts_at_login(places: &Places) -> bool {
    places.at_login().symlink_metadata().is_ok()
}

/// From now on the service starts at login, or doesn't. Otherwise it only runs once the window is opened.
pub fn at_login(places: &Places, starts: bool) -> io::Result<()> {
    if has_systemd() {
        // One of the version before may be there still, for a unit of the system's.
        let done = if starts { systemctl(&["enable", "--force", UNIT]) } else { systemctl(&["disable", UNIT]) };
        return if done { Ok(()) } else { Err(io::Error::other("systemd doesn't do it")) };
    }
    let place = places.autostart();
    if !starts {
        return fs::remove_file(place);
    }
    let service = exec(&places.service());
    let entry = format!(
        "[Desktop Entry]\nType=Application\nName=Mouse Master\nExec={service}\nIcon={ID}\nNoDisplay=true\nX-GNOME-Autostart-enabled=true\n"
    );
    put(&place, 0o644, |f| io::Write::write_all(f, entry.as_bytes()))
}

/// Takes everything away again except for the settings. What couldn't be is told.
pub fn remove(places: &Places, bus: Option<&Connection>) -> Result<(), String> {
    if let Some(bus) = bus {
        open::leave(bus);
    }
    if has_systemd() {
        systemctl(&["disable", "--now", UNIT]);
    }
    let entries = [
        places.unit(),
        places.on_the_bus(),
        places.entry(),
        places.icon_before(),
        places.autostart(),
        places.tool(),
        places.file(),
    ];
    let icons = places.icons().map(|(place, _)| place);
    for file in entries.iter().chain(&icons) {
        let _ = fs::remove_file(file);
    }
    // Whatever still runs may write there until it has stopped.
    stop(bus);
    for dir in [places.data.join("mouse-master"), places.state.clone(), crate::while_it_runs()] {
        let _ = fs::remove_dir_all(dir);
    }
    // Folders that nobody needs any more.
    for file in entries.iter().chain(&icons).filter(|f| f.starts_with(&places.data)) {
        for dir in file.ancestors().skip(1).take_while(|d| *d != places.data) {
            if fs::remove_dir(dir).is_err() {
                break;
            }
        }
    }
    if crate::rules::are_there() { crate::rules::forbid() } else { Ok(()) }
}

/// What has been put somewhere, and what was there before.
#[derive(Default)]
struct Changes(Vec<(PathBuf, u32, Option<Vec<u8>>)>);

impl Changes {
    /// Whether it wasn't there already.
    fn put(&mut self, place: &Path, mode: u32, bytes: &[u8]) -> io::Result<bool> {
        let before = fs::read(place).ok();
        if before.as_deref() == Some(bytes) {
            return Ok(false);
        }
        put(place, mode, |f| io::Write::write_all(f, bytes))?;
        self.0.push((place.into(), mode, before));
        Ok(true)
    }

    fn undo(self) {
        for (place, mode, before) in self.0.into_iter().rev() {
            let _ = match before {
                Some(bytes) => put(&place, mode, |f| io::Write::write_all(f, &bytes)),
                None => fs::remove_file(&place),
            };
        }
    }
}

/// The user's own systemd can be asked.
fn has_systemd() -> bool {
    env::var_os("XDG_RUNTIME_DIR").is_some_and(|run| Path::new(&run).join("systemd/private").exists())
}

fn systemctl(args: &[&str]) -> bool {
    quiet(outside::command("systemctl").arg("--user").args(args)).status().is_ok_and(|s| s.success())
}

fn quiet(command: &mut std::process::Command) -> &mut std::process::Command {
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
}

/// As systemd and D-Bus read it. `twice`: what has a meaning of its own unless it is there twice.
fn quoted(path: &Path, twice: &str) -> String {
    let mut text = String::from("\"");
    for c in path.to_string_lossy().chars() {
        if matches!(c, '"' | '\\') {
            text.push('\\');
        } else if twice.contains(c) {
            text.push(c);
        }
        text.push(c);
    }
    text + "\""
}

/// As an entry of the menu has it, where each backslash is there twice.
fn exec(path: &Path) -> String {
    let mut text = String::from("\"");
    for c in path.to_string_lossy().chars() {
        match c {
            '"' | '`' | '$' => text.extend(["\\\\", c.encode_utf8(&mut [0; 4])]),
            '\\' => text.push_str("\\\\\\\\"),
            '%' => text.push_str("%%"),
            c => text.push(c),
        }
    }
    text + "\""
}

fn entry(file: &Path) -> String {
    include_str!("../../../data/desktop/io.github.burakgon.MouseMaster.desktop")
        .replace("Exec=mouse-master", &format!("Exec={}", exec(file)))
}

/// KDE keeps icons in memory, and would show the one of the version before until the next login.
fn tell_kde() {
    if let Ok(bus) = Connection::session() {
        let _ = bus.emit_signal(None::<&str>, "/KIconLoader", "org.kde.KIconLoader", "iconChanged", &(0i32,));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_paths_as_each_of_them_reads_it() {
        let odd = Path::new("/home/a da/100% \"$x\"");
        assert_eq!(quoted(odd, "%"), r#""/home/a da/100%% \"$x\"""#);
        assert_eq!(quoted(odd, ""), r#""/home/a da/100% \"$x\"""#);
        assert_eq!(exec(odd), r#""/home/a da/100%% \\"\\$x\\"""#);
        let entry = entry(Path::new("/home/ada/.local/bin/mouse-master"));
        assert!(entry.contains("\nExec=\"/home/ada/.local/bin/mouse-master\"\n"));
        assert!(entry.contains("\nExec=\"/home/ada/.local/bin/mouse-master\" --show settings\n"));
    }

    #[test]
    fn what_has_changed_can_be_changed_back() {
        let home = tempfile::tempdir().unwrap();
        let (old, new) = (home.path().join("bin/old"), home.path().join("bin/new"));
        put(&old, 0o755, |f| io::Write::write_all(f, b"before")).unwrap();
        let mut changes = Changes::default();
        assert!(changes.put(&old, 0o755, b"after").unwrap() && changes.put(&new, 0o644, b"after").unwrap());
        assert!(!changes.put(&new, 0o644, b"after").unwrap(), "it is there already");
        changes.undo();
        assert_eq!(fs::read(&old).unwrap(), b"before");
        assert!(!new.exists());
    }
}
