//! What there is to settle between WebKit and the driver of the graphics card.

use std::{env, fs, path::Path};

use start::outside::set_for_us;

/// WebKit and NVIDIA's driver don't get on by themselves: that of Debian and Ubuntu leaves all drawing to the processor
/// then, a few pictures a second, and before 2.54.6 the desktop throws out the others, because they and the driver wait
/// for each other's pictures in two ways at once. On X11 the others can't hand over a picture at all, and nothing would
/// be seen. There, and with the drivers of old, it goes through the memory.
///
/// # Safety
/// Only while there is no other thread.
pub unsafe fn draw_well() {
    let Some(driver) = fs::read_to_string("/proc/driver/nvidia/version").ok().and_then(|t| nvidia(&t)) else { return };
    unsafe {
        if driver < 555 || !on_wayland() {
            return set_for_us("WEBKIT_DMABUF_RENDERER_FORCE_SHM", "1");
        }
        set_for_us("WEBKIT_FORCE_DMABUF_RENDERER", "1");
        if webkit() < (2, 54, 6) {
            set_for_us("__NV_DISABLE_EXPLICIT_SYNC", "1");
        }
    }
}

/// The page, and what it is told about the light. Where nothing draws but the processor it goes without: that would take
/// many seconds to get ready and all of the computer to move. Elsewhere it sees for itself whether it is quick enough.
/// `MOUSE_MASTER_LIGHT`, 1 or 0, decides that by hand.
pub fn page() -> &'static str {
    match env::var("MOUSE_MASTER_LIGHT").as_deref() {
        Ok("1") => "index.html?light",
        Ok("0") => "index.html?blind",
        _ if has_a_card() => "index.html",
        _ => "index.html?blind",
    }
}

fn has_a_card() -> bool {
    let mut devices = fs::read_dir("/dev/dri").into_iter().flatten().flatten();
    devices.any(|d| d.file_name().to_string_lossy().starts_with("renderD")) || Path::new("/dev/nvidiactl").exists()
}

pub fn on_wayland() -> bool {
    env::var_os("WAYLAND_DISPLAY").is_some() && !env::var("GDK_BACKEND").is_ok_and(|b| b.starts_with("x11"))
}

pub fn webkit() -> (u32, u32, u32) {
    use webkit2gtk::ffi::{webkit_get_major_version, webkit_get_micro_version, webkit_get_minor_version};
    // SAFETY: they return a number each, whatever else has been done.
    unsafe { (webkit_get_major_version(), webkit_get_minor_version(), webkit_get_micro_version()) }
}

/// "NVRM version: NVIDIA UNIX Open Kernel Module for x86_64  620.85  Release Build …" → 620
fn nvidia(told: &str) -> Option<u32> {
    let mut words = told.lines().next()?.split_whitespace();
    words.find_map(|w| {
        w.split_once('.').filter(|(_, rest)| rest.starts_with(|c: char| c.is_ascii_digit()))?.0.parse().ok()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_version_of_nvidias_driver() {
        assert_eq!(
            nvidia(
                "NVRM version: NVIDIA UNIX Open Kernel Module for x86_64  620.85  Release Build  (archlinux-builder@)\nGCC version: 16.1.1\n"
            ),
            Some(620)
        );
        assert_eq!(
            nvidia("NVRM version: NVIDIA UNIX x86_64 Kernel Module  535.183.01  Sun May 12 19:39:15 UTC 2024\n"),
            Some(535)
        );
        assert_eq!(nvidia(""), None);
    }
}
