//! How Mouse Master starts from its one file, settles in on a computer, and leaves it again.

pub mod libraries;
pub mod open;
pub mod outside;
pub mod rules;
pub mod settle;

use std::{env, fs, path::PathBuf};

/// What the desktop knows Mouse Master by.
pub const ID: &str = "io.github.burakgon.MouseMaster";
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// For what is only needed as long as somebody is logged in.
pub fn while_it_runs() -> PathBuf {
    env::var_os("XDG_RUNTIME_DIR").map_or_else(env::temp_dir, PathBuf::from).join("mouse-master")
}

/// The file that runs, and the folder it is while it does.
pub struct File {
    pub file: PathBuf,
    pub inside: PathBuf,
}

impl File {
    /// Nothing if it was built and started by hand.
    pub fn this() -> Option<File> {
        // What is started from another AppImage, such as a terminal, inherits what that one was told.
        let inside = fs::canonicalize(env::var_os("APPDIR")?).ok()?;
        if !env::current_exe().ok()?.starts_with(&inside) {
            return None;
        }
        Some(File { file: env::var_os("APPIMAGE")?.into(), inside })
    }
}
