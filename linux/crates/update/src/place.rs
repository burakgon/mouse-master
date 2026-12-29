//! Where the file is that Mouse Master runs from, and how another one gets there.

use std::{
    env, fs, io,
    os::unix::{fs::PermissionsExt, process::CommandExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

use crate::Trouble;

/// Where the user's programs keep what is theirs.
pub fn data() -> Option<PathBuf> {
    let chosen = env::var_os("XDG_DATA_HOME").map(PathBuf::from).filter(|p| p.is_absolute());
    chosen.or_else(|| Some(PathBuf::from(env::var_os("HOME")?).join(".local/share")))
}

/// The file writes down where it has settled in, since the service is unpacked from it and can't know.
fn noted() -> Option<PathBuf> {
    Some(data()?.join("mouse-master/place"))
}

/// The file that runs, if it may be replaced: nothing where somebody has moved it away or built it by hand.
pub fn place() -> Option<PathBuf> {
    let file = PathBuf::from(fs::read_to_string(noted()?).ok()?.trim_end_matches('\n'));
    let file = fs::canonicalize(file).ok()?;
    may_write(file.parent()?).then_some(file)
}

/// From now on this is the file that Mouse Master runs from. Nothing: it is from no file.
pub fn note(file: Option<&Path>) -> io::Result<()> {
    let noted = noted().ok_or(io::ErrorKind::NotFound)?;
    match file {
        Some(file) => put(&noted, 0o644, |f| io::Write::write_all(f, file.as_os_str().as_encoded_bytes())),
        None => match fs::remove_file(noted) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        },
    }
}

fn may_write(dir: &Path) -> bool {
    use rustix::fs::{Access, access};
    access(dir, Access::WRITE_OK | Access::EXEC_OK).is_ok()
}

/// Whatever happens meanwhile, the old one or the new one is there, and whole.
pub fn put(place: &Path, mode: u32, write: impl FnOnce(&mut fs::File) -> io::Result<()>) -> io::Result<()> {
    let dir = place.parent().ok_or(io::ErrorKind::NotFound)?;
    let name = place.file_name().ok_or(io::ErrorKind::NotFound)?.to_string_lossy();
    fs::create_dir_all(dir)?;
    let new = dir.join(format!(".{name}.new"));
    let written = fs::File::create(&new).and_then(|mut file| {
        write(&mut file)?;
        file.set_permissions(fs::Permissions::from_mode(mode))?;
        file.sync_all()
    });
    written.and_then(|_| fs::rename(&new, place)).inspect_err(|_| {
        let _ = fs::remove_file(&new);
    })
}

/// The new version takes the place of the file that runs, if it starts on this computer at all: otherwise nobody would
/// be left to put that right. What runs keeps the old one until it ends.
pub fn put_in_place(bytes: &[u8]) -> Result<PathBuf, Trouble> {
    let place = place().ok_or_else(|| Trouble::from(io::Error::from(io::ErrorKind::NotFound)))?;
    let next = place.with_file_name(".mouse-master.next");
    put(&next, 0o755, |file| io::Write::write_all(file, bytes))?;
    let starts = apart(&next, &["--wait"], "--version").status().is_ok_and(|s| s.success());
    let done = if starts {
        fs::rename(&next, &place).map_err(Trouble::from)
    } else {
        Err(Trouble::new("The new version doesn’t start on this computer, so this one stays."))
    };
    done.map(|()| place).inspect_err(|_| {
        let _ = fs::remove_file(&next);
    })
}

/// Starts the new one, which replaces the service that asks for it, and brings back the window if there is one.
pub fn take_over(place: &Path) -> Result<(), Trouble> {
    let mut new = apart(place, &["--unit=mouse-master-update"], "--settle").spawn()?;
    if has_systemd() {
        // This only waits until it is started.
        let started = new.wait()?.success();
        return if started { Ok(()) } else { Err(Trouble::new("The new version can’t be started.")) };
    }
    std::thread::spawn(move || new.wait());
    Ok(())
}

/// The user's own systemd can be asked.
pub fn has_systemd() -> bool {
    env::var_os("XDG_RUNTIME_DIR").is_some_and(|run| Path::new(&run).join("systemd/private").exists())
}

/// Whatever the service starts ends with it, and isn't allowed to open the file. The user's systemd starts it apart from
/// that.
fn apart(file: &Path, how: &[&str], what: &str) -> Command {
    let mut command = if has_systemd() {
        let mut command = Command::new("systemd-run");
        // When it has ended, another process takes the file down again. Killed with the rest it would stay mounted.
        command.args(["--user", "--collect", "--quiet", "--property=KillMode=process"]).args(how).arg("--").arg(file);
        command
    } else {
        let mut command = Command::new(file);
        command.process_group(0);
        command
    };
    command.arg(what).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    command
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use super::*;

    #[test]
    fn a_new_version_takes_its_place_whole_or_not_at_all() {
        let home = tempfile::tempdir().unwrap();
        // SAFETY: no other test of this crate reads or writes variables.
        unsafe { env::set_var("XDG_DATA_HOME", home.path().join("data")) };
        assert_eq!(place(), None, "it was never settled in");
        let file = home.path().join("bin/mouse-master");
        put(&file, 0o755, |f| f.write_all(b"old")).unwrap();
        note(Some(&file)).unwrap();
        let there = fs::canonicalize(&file).unwrap();
        assert_eq!(place(), Some(there.clone()));

        // The disk is full half way.
        let full = put(&file, 0o755, |f| f.write_all(b"half").and(Err(io::ErrorKind::StorageFull.into())));
        assert_eq!(Trouble::from(full.unwrap_err()).to_string(), "There isn’t enough room on the disk.");
        assert_eq!(fs::read(&file).unwrap(), b"old");

        // One for newer systems, say.
        assert!(put_in_place(b"#!/bin/sh\nexit 1").is_err() && put_in_place(b"\x7fELF").is_err());
        assert_eq!(fs::read(&file).unwrap(), b"old");

        let new = b"#!/bin/sh\n[ $1 = --version ]";
        assert_eq!(put_in_place(new).unwrap(), there);
        assert_eq!(fs::read(&file).unwrap(), new);
        assert_eq!(fs::metadata(&file).unwrap().permissions().mode() & 0o777, 0o755);
        assert_eq!(fs::read_dir(home.path().join("bin")).unwrap().count(), 1, "nothing is left lying around");

        // Where only somebody else may write, it isn't ours to replace.
        let dir = home.path().join("bin");
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o555)).unwrap();
        // Whoever is allowed everything may do this as well.
        assert!(place().is_none() || may_write(&dir));
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o755)).unwrap();

        // Moved or deleted since: whoever has done that doesn't want another one there.
        fs::remove_file(&file).unwrap();
        assert_eq!(place(), None);
        assert!(put_in_place(new).is_err() && !file.exists());
        note(None).unwrap();
        note(None).unwrap();
    }
}
