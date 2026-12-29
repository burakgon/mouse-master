//! Programs that aren't part of Mouse Master.
//!
//! What is started from here would inherit where the file has its own libraries. Those are older than the ones of a
//! current system, whose programs don't run with them.

use std::{
    env,
    ffi::{OsStr, OsString},
    process::Command,
    sync::Mutex,
};

/// To start a program of the system's.
pub fn command(program: impl AsRef<OsStr>) -> Command {
    let mut command = Command::new(program);
    for (name, value) in changes() {
        match value {
            Some(value) => command.env(name, value),
            None => command.env_remove(name),
        };
    }
    command
}

static OURS: Mutex<Vec<&str>> = Mutex::new(Vec::new());

/// Sets a variable that is only meant for Mouse Master, unless the user has set it.
///
/// # Safety
/// Only while there is no other thread.
pub unsafe fn set_for_us(name: &'static str, value: &str) {
    if env::var_os(name).is_none() {
        unsafe { env::set_var(name, value) };
        OURS.lock().unwrap().push(name);
    }
}

/// Variables that have another value for programs of the system's, or none.
pub fn changes() -> Vec<(OsString, Option<String>)> {
    let place = env::var("APPDIR").unwrap_or_default();
    let mut changes = if place.is_empty() { Vec::new() } else { without(&place, env::vars_os()) };
    changes.extend(OURS.lock().unwrap().iter().map(|name| (name.into(), None)));
    changes
}

/// `place`: where the file is mounted. Most of these variables are lists, and what was in them before comes after it.
fn without(place: &str, vars: impl Iterator<Item = (OsString, OsString)>) -> Vec<(OsString, Option<String>)> {
    vars.filter_map(|(name, value)| {
        if ["APPDIR", "APPIMAGE", "ARGV0", "OWD"].iter().any(|own| name == *own) {
            return Some((name, None));
        }
        let parts = value.to_str()?.split(':');
        if !parts.clone().any(|p| p.starts_with(place)) {
            return None;
        }
        // An empty part would be the current folder.
        let rest: Vec<&str> = parts.filter(|p| !p.is_empty() && !p.starts_with(place)).collect();
        Some((name, Some(rest.join(":")).filter(|r| !r.is_empty())))
    })
    .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn other_programs_get_what_they_had_before() {
        let vars = [
            ("APPDIR", "/tmp/.mount_mouse1"),
            ("APPIMAGE", "/home/ada/.local/bin/mouse-master"),
            ("ARGV0", "mouse-master"),
            ("DBUS_SESSION_BUS_ADDRESS", "unix:path=/run/user/1000/bus"),
            ("GTK_PATH", "/tmp/.mount_mouse1/usr/lib/gtk-3.0"),
            ("LD_LIBRARY_PATH", "/tmp/.mount_mouse1/usr/lib:/tmp/.mount_mouse1/usr/lib/spare/libz.so.1:/opt/cuda/lib"),
            ("XDG_DATA_DIRS", "/tmp/.mount_mouse1/usr/share:/usr/share:/usr/local/share"),
        ];
        let changes = without("/tmp/.mount_mouse1", vars.iter().map(|(n, v)| (n.into(), v.into())));
        let expected = [
            ("APPDIR", None),
            ("APPIMAGE", None),
            ("ARGV0", None),
            ("GTK_PATH", None),
            ("LD_LIBRARY_PATH", Some("/opt/cuda/lib")),
            ("XDG_DATA_DIRS", Some("/usr/share:/usr/local/share")),
        ];
        assert_eq!(changes, expected.map(|(n, v)| (OsString::from(n), v.map(String::from))));
    }
}
