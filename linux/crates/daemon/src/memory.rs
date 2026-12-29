//! What the service remembers besides the settings, in `$XDG_STATE_HOME/mouse-master/state.json`: how every mouse was
//! the last time it was here, and which version ran before.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tokio::sync::broadcast::error::RecvError;
use tracing::warn;

use crate::config::write_file;
use crate::devices::snapshot::DeviceSnapshot;
use crate::devices::{DaemonEvent, Shared};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub fn path() -> PathBuf {
    dirs::state_dir().unwrap_or_else(|| PathBuf::from(".local/state")).join("mouse-master/state.json")
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct Kept {
    /// The version whose news somebody has seen.
    seen: String,
    /// The one that ran last.
    ran: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    waits: Option<Waits>,
    devices: Vec<DeviceSnapshot>,
}

/// A newer version that is in place already. This one goes on until that one is started.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Waits {
    pub version: String,
    /// It was to take over, and didn't. It isn't tried again and again.
    pub tried: bool,
}

pub struct Memory {
    path: PathBuf,
    kept: Mutex<Kept>,
    /// The version that ran the last time, if this is a newer one.
    pub updated_from: Option<String>,
}

impl Memory {
    /// `config`: 0.1.0 kept no notes, but it had one.
    pub fn open(path: PathBuf, config: &Path) -> Memory {
        let read = std::fs::read_to_string(&path).ok().and_then(|text| serde_json::from_str(&text).ok());
        let first = if config.exists() { "0.1.0" } else { VERSION };
        let mut kept = read.unwrap_or_else(|| Kept { seen: first.into(), ran: first.into(), ..Default::default() });
        kept.waits = kept.waits.filter(|w| newer(&w.version, VERSION));
        let before = std::mem::replace(&mut kept.ran, VERSION.into());
        let updated_from = newer(VERSION, &before).then_some(before);
        Memory { path, kept: Mutex::new(kept), updated_from }
    }

    pub fn devices(&self) -> Vec<DeviceSnapshot> {
        self.kept.lock().devices.clone()
    }

    /// The version that was here before, for as long as nobody has looked at what is new since.
    pub fn news(&self) -> Option<String> {
        let seen = self.kept.lock().seen.clone();
        newer(VERSION, &seen).then_some(seen)
    }

    pub fn waits(&self) -> Option<Waits> {
        self.kept.lock().waits.clone()
    }

    pub fn wait(&self, version: &str, tried: bool) {
        self.kept.lock().waits = Some(Waits { version: version.into(), tried });
    }

    pub fn seen_news(&self) {
        self.kept.lock().seen = VERSION.into();
    }

    pub fn save(&self, shared: &Shared) {
        let text = {
            let mut kept = self.kept.lock();
            kept.devices = shared.registry.snapshots().iter().map(|d| (**d).clone().away()).collect();
            serde_json::to_string(&*kept).unwrap_or_default()
        };
        if std::fs::read_to_string(&self.path).is_ok_and(|t| t == text) {
            return;
        }
        if let Err(e) = write_file(&self.path, &text) {
            warn!("cannot write {}: {e:#}", self.path.display());
        }
    }
}

/// Writes it down some time after something has changed.
pub async fn keep(shared: Arc<Shared>) {
    let mut events = shared.events.subscribe();
    shared.memory.save(&shared);
    loop {
        match events.recv().await {
            Ok(DaemonEvent::Changed) | Err(RecvError::Lagged(_)) => {
                tokio::time::sleep(Duration::from_secs(5)).await;
                events = events.resubscribe();
                shared.memory.save(&shared);
            }
            Ok(_) => {}
            Err(RecvError::Closed) => return,
        }
    }
}

/// "2.1.0" is newer than "2.0.3".
fn newer(a: &str, b: &str) -> bool {
    let parts = |v: &str| -> Vec<u32> {
        v.split(['-', '+']).next().unwrap_or_default().split('.').map(|p| p.parse().unwrap_or(0)).collect()
    };
    parts(a) > parts(b)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn news_since_the_version_that_was_here_before() {
        let dir = tempfile::tempdir().unwrap();
        let (state, config) = (dir.path().join("state.json"), dir.path().join("config.toml"));
        // A new installation has no news.
        let memory = Memory::open(state.clone(), &config);
        assert_eq!((memory.news(), memory.updated_from.as_deref()), (None, None));
        // 0.1.0 left a configuration, and no notes.
        std::fs::write(&config, "").unwrap();
        let memory = Memory::open(state.clone(), &config);
        assert_eq!((memory.news().as_deref(), memory.updated_from.as_deref()), (Some("0.1.0"), Some("0.1.0")));
        // Nobody has looked: the news stay, but it isn't new that there was an update.
        let kept = serde_json::to_string(&*memory.kept.lock()).unwrap();
        std::fs::write(&state, kept).unwrap();
        let memory = Memory::open(state.clone(), &config);
        assert_eq!((memory.news().as_deref(), memory.updated_from.as_deref()), (Some("0.1.0"), None));
        memory.seen_news();
        assert_eq!(memory.news(), None);
    }

    #[test]
    fn a_version_that_waits_does_so_until_it_runs() {
        let dir = tempfile::tempdir().unwrap();
        let state = dir.path().join("state.json");
        let waits = |version: &str| {
            let memory = Memory::open(state.clone(), dir.path());
            memory.wait(version, true);
            std::fs::write(&state, serde_json::to_string(&*memory.kept.lock()).unwrap()).unwrap();
            Memory::open(state.clone(), dir.path()).waits()
        };
        assert_eq!(waits("9.0.0"), Some(Waits { version: "9.0.0".into(), tried: true }));
        assert_eq!((waits(VERSION), waits("1.9.9")), (None, None));
    }

    #[test]
    fn versions() {
        assert!(newer("2.0.0", "0.1.0") && newer("2.10.0", "2.9.9") && newer("2.0.1", "2.0"));
        assert!(!newer("2.0.0", "2.0.0") && !newer("2.0.0-beta", "2.0.0") && !newer("1.9", "2.0"));
    }
}
