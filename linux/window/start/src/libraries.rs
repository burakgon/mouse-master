//! GTK and WebKit: those of the computer, or those that come along.
//!
//! The computer's own are better where they are as new: they know its graphics chip and its fonts, and don't grow old.
//! So from what comes along only that is taken that is missing here.

use std::{
    env,
    ffi::{CStr, CString, OsStr},
    fs, io,
    os::unix::{ffi::OsStrExt, fs::symlink},
    path::{Path, PathBuf},
    process::Command,
};

/// `own` or `system` decides without looking at how new they are.
const CHOICE: &str = "MOUSE_MASTER_LIBRARIES";
/// These two belong together.
const WEBKIT: [&str; 2] = ["libwebkit2gtk-4.1.so.0", "libjavascriptcoregtk-4.1.so.0"];
const GTK: &str = "libgtk-3.so.0";

/// The window, with the libraries it goes with here.
pub fn window(inside: &Path) -> io::Result<Command> {
    let usr = inside.join("usr");
    let mut window = Command::new(usr.join("bin/mouse-master"));
    let system = match env::var(CHOICE).as_deref() {
        Ok("own") => false,
        Ok("system") => true,
        _ => fits(&usr),
    };
    if system {
        return Ok(window);
    }
    let missing = missing(&usr)?;
    if missing.join(GTK).symlink_metadata().is_ok() {
        window.env("GTK_IM_MODULE_FILE", usr.join("share/mouse-master/immodules.cache"));
        window.env("GSETTINGS_SCHEMA_DIR", usr.join("share/glib-2.0/schemas"));
    }
    let before = env::var_os("LD_LIBRARY_PATH");
    let paths = [missing].into_iter().chain(before.iter().flat_map(env::split_paths));
    window.env("LD_LIBRARY_PATH", env::join_paths(paths).map_err(io::Error::other)?);
    // From there WebKit finds its other programs, see packaging/appimage.sh. It isn't inside of the file: whoever is
    // started from here would keep that mounted.
    window.current_dir(crate::while_it_runs());
    Ok(window)
}

/// Whether this computer has a WebKit that is as new as the one that comes along.
fn fits(usr: &Path) -> bool {
    let version = |text: &str| {
        let mut parts = text.trim().split('.').map(|p| p.parse::<u32>().ok());
        Some((parts.next()??, parts.next()??))
    };
    let ours = fs::read_to_string(usr.join("share/mouse-master/webkit")).ok();
    let Some(ours) = ours.as_deref().and_then(version) else { return true };
    theirs().is_some_and(|theirs| theirs >= ours)
}

fn theirs() -> Option<(u32, u32)> {
    // SAFETY: both are functions without arguments that return a number, whatever else has been done.
    unsafe {
        let webkit = libc::dlopen(c"libwebkit2gtk-4.1.so.0".as_ptr(), libc::RTLD_LAZY);
        if webkit.is_null() {
            return None;
        }
        let number = |name: &CStr| {
            let found = libc::dlsym(webkit, name.as_ptr());
            (!found.is_null()).then(|| std::mem::transmute::<*mut libc::c_void, extern "C" fn() -> u32>(found)())
        };
        Some((number(c"webkit_get_major_version")?, number(c"webkit_get_minor_version")?))
    }
}

/// A folder with a link to each library that this computer doesn't have, and to what these bring along. There is one
/// window at a time, so it is always the same.
fn missing(usr: &Path) -> io::Result<PathBuf> {
    let links = crate::while_it_runs().join("lib");
    let _ = fs::remove_dir_all(&links);
    fs::create_dir_all(&links)?;
    for library in fs::read_dir(usr.join("lib"))?.flatten() {
        let (path, name) = (library.path(), library.file_name());
        if path.is_dir() || WEBKIT.iter().any(|w| name == *w) || !loads(&name) {
            symlink(path, links.join(name))?;
        }
    }
    Ok(links)
}

fn loads(name: &OsStr) -> bool {
    let Ok(name) = CString::new(name.as_bytes()) else { return false };
    // SAFETY: these are libraries that every program on a desktop loads.
    unsafe { !libc::dlopen(name.as_ptr(), libc::RTLD_LAZY).is_null() }
}
