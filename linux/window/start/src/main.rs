//! The first program that runs when somebody opens the file. It settles in, sees whether there is a window already, and
//! starts one with the libraries that go with this computer.

use std::{
    env, fs,
    io::{self, Read},
    os::unix::process::CommandExt,
    path::Path,
    process::ExitCode,
};

use mouse_master_update::put;
use rustix::fs::{Access, access};
use start::{
    File, VERSION, libraries, open, outside, rules,
    settle::{self, Places},
};

const HELP: &str = "Mouse Master

  mouse-master                  opens the window
  mouse-master --show NAME      … and shows `settings`, `news`, or the mouse with this id
  mouse-master --allow          lets you use every mouse, and asks for your password once
  mouse-master --remove         takes everything away again except your settings
  mouse-master --version";

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let done = match args[..] {
        [] => show(""),
        ["--show", name] => show(name),
        ["--allow"] => rules::allow(),
        ["--settle"] => settle(),
        ["--remove"] => remove(),
        ["--version"] => {
            println!("mouse-master {VERSION}");
            Ok(())
        }
        ["--help" | "-h"] => {
            println!("{HELP}");
            Ok(())
        }
        _ => Err(format!("I don't know what {} means.\n\n{HELP}", args.join(" "))),
    };
    match done {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}

fn show(name: &str) -> Result<(), String> {
    let this = File::this();
    if let (Some(this), Some(places)) = (&this, Places::new()) {
        move_in(&this.file, &places.file(), name);
    }
    if open::bus().is_ok_and(|bus| open::show(&bus, name)) {
        return Ok(());
    }
    // Without the file it is the folder that somebody has made of it.
    let inside = match this {
        Some(this) => this.inside,
        None => env::current_exe().ok().and_then(|e| Some(e.parent()?.to_path_buf())).ok_or("Where am I?")?,
    };
    let mut window = libraries::window(&inside).map_err(|e| format!("The libraries can't be put together: {e}"))?;
    if !name.is_empty() {
        window.args(["--show", name]);
    }
    // Only comes back when that didn't work.
    Err(format!("The window doesn't open: {}", window.exec()))
}

/// Wherever it was opened, it goes to where the user's other programs are, and goes on from there.
fn move_in(file: &Path, place: &Path, name: &str) {
    let is_there = fs::canonicalize(file).is_ok_and(|file| fs::canonicalize(place).is_ok_and(|place| file == place));
    // The window of 2.0.0 hands its libraries on to the version after it, which would take them for those of the
    // computer. Started once more it has none of them.
    if is_there && !outside::changes().iter().any(|(name, _)| name == "LD_LIBRARY_PATH") {
        return;
    }
    let there = place.symlink_metadata().is_ok();
    // Somebody else's program of that name.
    if there && !is_appimage(place) {
        return;
    }
    let known = there.then(|| version_at(place)).flatten();
    // An older one that was kept somewhere doesn't come back by being opened, and the same one needn't come again.
    let size = |file: &Path| fs::metadata(file).map(|m| m.len()).ok();
    let stays = known.is_some_and(|v| open::is_newer(&v, VERSION) || (v == VERSION && size(place) == size(file)));
    if !stays && let Err(e) = put(place, 0o755, |new| io::copy(&mut fs::File::open(file)?, new).map(|_| ())) {
        eprintln!("Mouse Master can't be put into {}: {e}", place.display());
        return;
    }
    // Nothing can be started from some homes. Then it goes on from here.
    if let Err(e) = access(place, Access::EXEC_OK) {
        eprintln!("{} can't be started: {e}", place.display());
        return;
    }
    let mut there = outside::command(place);
    if !name.is_empty() {
        there.args(["--show", name]);
    }
    let e = there.exec();
    eprintln!("{} can't be started: {e}", place.display());
}

fn version_at(program: &Path) -> Option<String> {
    let said = outside::command(program).arg("--version").output().ok()?;
    String::from_utf8_lossy(&said.stdout).trim().strip_prefix("mouse-master ").map(String::from)
}

fn is_appimage(file: &Path) -> bool {
    let mut head = [0; 11];
    fs::File::open(file).and_then(|mut f| f.read_exact(&mut head)).is_ok()
        && head.starts_with(b"\x7fELF")
        && head.ends_with(b"AI\x02")
}

/// After an update, asked for by the service of the version before.
fn settle() -> Result<(), String> {
    let (this, places) = File::this().zip(Places::new()).ok_or("There is no file to settle in.")?;
    let bus = open::bus().ok();
    settle::settle(&this, &places, bus.as_ref()).map_err(|e| format!("Mouse Master {VERSION} can't settle in: {e}"))?;
    if let Some(bus) = &bus {
        open::renew(bus);
    }
    Ok(())
}

fn remove() -> Result<(), String> {
    let places = Places::new().ok_or("Whose home is this?")?;
    settle::remove(&places, open::bus().ok().as_ref())?;
    println!("Mouse Master is gone. Your settings are still in ~/.config/mouse-master.");
    Ok(())
}
