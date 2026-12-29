//! Programs that aren't part of Mouse Master.
//!
//! What is started from here would inherit where the file has its own libraries. Those are older than the ones of a
//! current system, whose programs don't run with them.

use std::{
    env,
    ffi::{OsStr, OsString},
    os::unix::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
};

/// To start a program of the system's, from the home folder as the menu does.
pub fn command(program: impl AsRef<OsStr>) -> Command {
    let mut command = Command::new(program);
    if let Some(home) = env::var_os("HOME") {
        command.current_dir(home);
    }
    for (name, value) in changes() {
        match value {
            Some(value) => command.env(name, value),
            None => command.env_remove(name),
        };
    }
    // The file stays mounted until nobody has a certain pipe open any more. WebKit's programs need that until they end,
    // and get the pipe. Whoever is started here may stay much longer, and doesn't.
    // SAFETY: it is only said of each open file that it isn't handed on, which may be done at that moment.
    unsafe {
        command.pre_exec(|| {
            for open in 3..1024 {
                libc::fcntl(open, libc::F_SETFD, libc::FD_CLOEXEC);
            }
            Ok(())
        })
    };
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
    // Where the file is mounted, and where the libraries are that this computer doesn't have.
    let mut places = vec![crate::while_it_runs()];
    places.extend(env::var_os("APPDIR").filter(|p| !p.is_empty()).map(PathBuf::from));
    let mut changes = without(&places, env::vars_os());
    changes.extend(OURS.lock().unwrap().iter().map(|name| (name.into(), None)));
    changes
}

/// `places`: the folders that are ours. Most variables are lists, and what was in them before comes after those.
fn without(places: &[PathBuf], vars: impl Iterator<Item = (OsString, OsString)>) -> Vec<(OsString, Option<String>)> {
    let is_ours = |part: &str| places.iter().any(|place| Path::new(part).starts_with(place));
    vars.filter_map(|(name, value)| {
        if ["APPDIR", "APPIMAGE", "ARGV0", "OWD"].iter().any(|own| name == *own) {
            return Some((name, None));
        }
        let parts = value.to_str()?.split(':');
        if !parts.clone().any(is_ours) {
            return None;
        }
        // An empty part would be the current folder.
        let rest: Vec<&str> = parts.filter(|p| !p.is_empty() && !is_ours(p)).collect();
        Some((name, Some(rest.join(":")).filter(|r| !r.is_empty())))
    })
    .collect()
}

#[cfg(test)]
mod tests {
    use std::{
        io::{self, Read},
        time::Instant,
    };

    use rustix::io::{FdFlags, fcntl_setfd};

    use super::*;

    #[test]
    fn other_programs_do_not_hold_the_file() {
        let (mut end, pipe) = io::pipe().unwrap();
        fcntl_setfd(&pipe, FdFlags::empty()).unwrap();
        let (begun, mut other) = (Instant::now(), command("sleep").arg("5").spawn().unwrap());
        drop(pipe);
        // This would wait for the other one if it had the pipe.
        assert_eq!(end.read(&mut [0]).unwrap(), 0);
        assert!(begun.elapsed().as_secs() < 4);
        other.kill().and_then(|()| other.wait()).unwrap();
    }

    #[test]
    fn other_programs_get_what_they_had_before() {
        let vars = [
            ("APPDIR", "/tmp/.mount_mouse1"),
            ("APPIMAGE", "/home/ada/.local/bin/mouse-master"),
            ("ARGV0", "mouse-master"),
            ("DBUS_SESSION_BUS_ADDRESS", "unix:path=/run/user/1000/bus"),
            ("GSETTINGS_SCHEMA_DIR", "/tmp/.mount_mouse1/usr/share/glib-2.0/schemas"),
            ("LD_LIBRARY_PATH", "/run/user/1000/mouse-master/lib:/opt/cuda/lib"),
            ("XDG_DATA_DIRS", "/tmp/.mount_mouse1/usr/share:/usr/share:/run/user/1000/mouse-master-2/share"),
            ("XDG_RUNTIME_DIR", "/run/user/1000"),
        ];
        let places = ["/run/user/1000/mouse-master", "/tmp/.mount_mouse1"].map(PathBuf::from);
        let changes = without(&places, vars.iter().map(|(n, v)| (n.into(), v.into())));
        let expected = [
            ("APPDIR", None),
            ("APPIMAGE", None),
            ("ARGV0", None),
            ("GSETTINGS_SCHEMA_DIR", None),
            ("LD_LIBRARY_PATH", Some("/opt/cuda/lib")),
            ("XDG_DATA_DIRS", Some("/usr/share:/run/user/1000/mouse-master-2/share")),
        ];
        assert_eq!(changes, expected.map(|(n, v)| (OsString::from(n), v.map(String::from))));
    }
}
