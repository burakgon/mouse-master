//! Other programs that take mice over as well. Together with one of them, a button would be taken over twice.

use std::ffi::OsStr;
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::MetadataExt;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use tracing::{info, warn};

use crate::devices::{DaemonEvent, DeviceMsg, Shared};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Conflict {
    pub id: &'static str,
    pub name: &'static str,
    pub pid: i32,
}

const KNOWN: [(&str, &str); 2] = [("solaar", "Solaar"), ("logid", "logiops")];

/// Those that run now.
fn running() -> Vec<Conflict> {
    let mut found: Vec<Conflict> = Vec::new();
    let Ok(entries) = std::fs::read_dir("/proc") else { return found };
    for entry in entries.flatten() {
        let Some(pid) = entry.file_name().to_str().and_then(|n| n.parse().ok()) else { continue };
        let Ok(cmdline) = std::fs::read(entry.path().join("cmdline")) else { continue };
        // argv[0] and, for interpreted programs, argv[1] (python3 /usr/bin/solaar).
        for arg in cmdline.split(|b| *b == 0).take(2) {
            let program = Path::new(OsStr::from_bytes(arg)).file_name();
            if let Some((id, name)) = KNOWN.into_iter().find(|k| program == Some(OsStr::new(k.0))) {
                if !found.iter().any(|c| c.id == id) {
                    found.push(Conflict { id, name, pid });
                }
            }
        }
    }
    found
}

/// Follows them, and whether there is a virtual keyboard. One that quits may leave its own settings on the devices, so
/// ours are applied again.
pub async fn watch(shared: Arc<Shared>) {
    let mut input = shared.input_available();
    loop {
        let now = tokio::task::spawn_blocking(running).await.unwrap_or_default();
        let before = std::mem::replace(&mut *shared.conflicts.lock(), now.clone());
        for c in now.iter().filter(|c| !before.contains(c)) {
            warn!("{} takes mice over as well; run only one of them", c.name);
        }
        if before.iter().any(|c| !now.contains(c)) {
            info!("applying settings again, since another program has quit");
            shared.tell_all(|| DeviceMsg::Resync);
        }
        let input_now = shared.input_available();
        if now != before || input_now != input {
            input = input_now;
            shared.emit(DaemonEvent::Changed);
        }
        tokio::time::sleep(Duration::from_secs(5)).await;
    }
}

/// Asks one of them to quit.
pub fn quit(shared: &Shared, id: &str) -> Result<(), String> {
    let found = shared.conflicts.lock().iter().find(|c| c.id == id).cloned();
    let Some(Conflict { name, pid, .. }) = found else { return Ok(()) };
    let ours = std::fs::metadata(format!("/proc/{pid}")).is_ok_and(|m| m.uid() == unsafe { libc::getuid() });
    if !ours {
        return Err(format!("{name} belongs to the system. “sudo systemctl disable --now {id}” stops it."));
    }
    match unsafe { libc::kill(pid, libc::SIGTERM) } {
        0 => Ok(()),
        _ => Err(format!("{name} can’t be stopped: {}", std::io::Error::last_os_error())),
    }
}
