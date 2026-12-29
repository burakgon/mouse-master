//! Keeps the one file up to date that Mouse Master is on Linux.
//!
//! The service looks at the newest release on GitHub, fetches the AppImage, checks it against the
//! key that is built in here, and puts it where the one is that runs. The new file then settles in
//! (`mouse-master --settle`): it unpacks its own service and starts that instead of the old one.
//!
//! Nothing that isn't signed with our key is ever put in place, wherever it comes from.
//!
//! The file at [`place`] is also what opens the window: without anything, or with `--show` and `settings`, `news` or
//! the id of a mouse. If it is open already it comes to the front.

#[cfg(feature = "fetch")]
mod fetch;
mod place;
mod trouble;

#[cfg(feature = "fetch")]
pub use fetch::{Release, fetch, newest};
pub use place::{data, has_systemd, note, place, put, put_in_place, take_over};
pub use trouble::Trouble;

/// This version. It stands in one place for the Mac and for Linux, at the root.
pub const VERSION: &str = include_str!("../../../../VERSION").trim_ascii();
/// The file of a release that is for this computer. Its signature is called the same, with `.sig`.
pub const FILE: &str = "Mouse-Master-x86_64.AppImage";
