//! Newer versions: looks for them a few times a day, fetches them, and has them take over when nobody would notice, that
//! is while no window is open and no button is held. `mouse-master-update` knows how each of these is done.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use mouse_master_update::{Release, Trouble};
use parking_lot::Mutex;
use tokio::sync::Notify;
use tokio::time::Instant;
use tracing::{error, info};

use crate::contract::{Phase, Update};
use crate::devices::{DaemonEvent, Shared};
use crate::memory::VERSION;

const FIRST: Duration = Duration::from_secs(15);
const EVERY: Duration = Duration::from_secs(6 * 3600);
/// Offline right after login, say.
const AFTER_TROUBLE: Duration = Duration::from_secs(30 * 60);
/// How often it is asked whether this is a good moment.
const MOMENT: Duration = Duration::from_secs(2);
/// If this process is still there by then, the new version hasn't taken over.
const TAKES: Duration = Duration::from_secs(60);

#[derive(Default)]
pub struct Updates {
    /// The file that can be replaced. Nothing: somebody has built this by hand, and looks after it.
    place: Option<PathBuf>,
    now: Mutex<Update>,
    release: Mutex<Option<Release>>,
    /// One thing after the other.
    turn: tokio::sync::Mutex<()>,
    /// Somebody wants to be kept up to date from now on.
    pub wanted: Notify,
}

impl Updates {
    /// `waits`: the version that is in place already, and only has to be started.
    pub fn new(place: Option<PathBuf>, waits: Option<String>) -> Updates {
        let phase = if waits.is_some() { Phase::Ready } else { Phase::Idle };
        let now = Update { phase, available: waits.is_some(), latest_version: waits, ..Default::default() };
        Updates { place, now: Mutex::new(now), ..Default::default() }
    }

    pub fn now(&self) -> Option<Update> {
        self.place.as_ref().map(|_| self.now.lock().clone())
    }
}

/// These wait for the net and the disk.
async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, Trouble> + Send + 'static) -> Result<T, String> {
    let done = tokio::task::spawn_blocking(work).await;
    done.map_err(|e| e.to_string())?.map_err(|e| e.to_string())
}

impl Shared {
    fn updating(&self, change: impl FnOnce(&mut Update)) {
        change(&mut self.updates.now.lock());
        self.emit(DaemonEvent::Changed);
    }

    fn place(&self) -> Result<PathBuf, String> {
        self.updates.place.clone().ok_or_else(|| "This copy of Mouse Master can’t update itself.".into())
    }

    fn by_itself(&self) -> bool {
        self.config.general().check_for_updates
    }

    /// The newest version is in place already.
    fn is_ready(&self) -> bool {
        let latest = self.updates.now.lock().latest_version.clone();
        self.memory.waits().is_some_and(|w| Some(w.version) == latest)
    }

    fn trouble(&self, what: &str, error: String) -> String {
        error!("{what}: {error}");
        let phase = if self.is_ready() { Phase::Ready } else { Phase::Idle };
        self.updating(|u| (u.phase, u.error) = (phase, Some(error.clone())));
        error
    }

    async fn look(&self) -> Result<(), String> {
        self.place()?;
        if matches!(self.updates.now.lock().phase, Phase::Downloading | Phase::Installing) {
            return Ok(());
        }
        let _turn = self.updates.turn.lock().await;
        self.updating(|u| u.phase = Phase::Checking);
        let found = match blocking(mouse_master_update::newest).await {
            Ok(found) => found,
            Err(e) => return Err(self.trouble("cannot look for updates", e)),
        };
        let checked = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64;
        // A release that has nothing for this computer isn't one here.
        let available = found.as_ref().is_some_and(|r| r.is_newer_than(VERSION) && r.can_be_fetched());
        let latest = found.as_ref().map(|r| r.version.clone());
        if let Some(version) = latest.as_ref().filter(|_| available) {
            info!("Mouse Master {version} is out, and this is {VERSION}");
        }
        let waits = self.memory.waits().filter(|w| available && Some(&w.version) == latest.as_ref());
        self.updating(|u| {
            *u = Update {
                phase: if waits.is_some() { Phase::Ready } else { Phase::Idle },
                available,
                latest_version: latest,
                notes: found.as_ref().and_then(|r| r.notes.clone()),
                page_url: found.as_ref().map(|r| r.page.clone()),
                checked_at: Some(checked),
                // That is as true as before.
                error: waits.filter(|w| w.tried).map(|w| didnt_start(&w.version)),
                ..Default::default()
            }
        });
        *self.updates.release.lock() = found;
        Ok(())
    }

    /// Fetches the newest version and puts it in place, unless it is there already.
    async fn fetch(self: &Arc<Self>) -> Result<(), String> {
        let _turn = self.updates.turn.lock().await;
        if !self.updates.now.lock().available || self.is_ready() {
            return Ok(());
        }
        let Some(release) = self.updates.release.lock().clone() else { return Ok(()) };
        let version = release.version.clone();
        self.updating(|u| (u.phase, u.progress, u.error) = (Phase::Downloading, 0.0, None));
        let shared = self.clone();
        let done = blocking(move || {
            let bytes = mouse_master_update::fetch(&release, |share| {
                if share - shared.updates.now.lock().progress >= 0.01 {
                    shared.updating(|u| u.progress = share);
                }
            })?;
            mouse_master_update::put_in_place(&bytes)
        });
        if let Err(e) = done.await {
            return Err(self.trouble(&format!("cannot fetch Mouse Master {version}"), e));
        }
        info!("Mouse Master {version} is here");
        self.memory.wait(&version, false);
        self.memory.save(self);
        self.updating(|u| (u.phase, u.progress) = (Phase::Ready, 1.0));
        Ok(())
    }

    /// The new version replaces this very process.
    async fn take_over(self: &Arc<Self>) -> Result<(), String> {
        let place = self.place()?;
        let version = self.updates.now.lock().latest_version.clone().unwrap_or_default();
        info!("Mouse Master {version} takes over");
        self.updating(|u| (u.phase, u.error) = (Phase::Installing, None));
        self.memory.wait(&version, true);
        self.memory.save(self);
        let failed = format!("Mouse Master {version} cannot take over");
        if let Err(e) = blocking(move || mouse_master_update::take_over(&place)).await {
            return Err(self.trouble(&failed, e));
        }
        let shared = self.clone();
        tokio::spawn(async move {
            tokio::time::sleep(TAKES).await;
            shared.trouble(&failed, didnt_start(&version));
        });
        Ok(())
    }

    /// Somebody wants to know. Says what there is, or what went wrong.
    pub async fn check_updates(self: &Arc<Self>) -> Result<String, String> {
        self.look().await?;
        let now = self.updates.now.lock().clone();
        let version = now.latest_version.unwrap_or_default();
        if !now.available {
            return Ok("This is the newest".into());
        }
        if now.phase == Phase::Ready || !self.by_itself() {
            return Ok(format!("There is Mouse Master {version}"));
        }
        let shared = self.clone();
        tokio::spawn(async move { shared.fetch().await });
        Ok(format!("Mouse Master {version} is on its way"))
    }

    /// Somebody wants the newest version now.
    pub async fn install_update(self: &Arc<Self>) -> Result<(), String> {
        if !self.updates.now.lock().available {
            self.look().await?;
        }
        self.fetch().await?;
        if self.updates.now.lock().phase == Phase::Installing {
            return Ok(());
        }
        if self.is_ready() { self.take_over().await } else { Err("This is the newest".into()) }
    }

    /// The new version may take over by itself: it wasn't in vain before, no window is open and no button is held.
    fn is_good_moment(&self) -> bool {
        !self.is_heard() && self.down.lock().is_empty() && self.memory.waits().is_some_and(|w| !w.tried)
    }
}

fn didnt_start(version: &str) -> String {
    format!("Mouse Master {version} didn’t start here, so {VERSION} goes on.")
}

/// Keeps Mouse Master up to date for as long as somebody wants that.
pub async fn run(shared: Arc<Shared>) {
    if shared.updates.place.is_none() {
        return;
    }
    if let Some(waits) = shared.memory.waits().filter(|w| w.tried) {
        shared.trouble("the update was in vain", didnt_start(&waits.version));
    }
    let mut due = Instant::now() + FIRST;
    loop {
        let waits = shared.updates.now.lock().phase == Phase::Ready && shared.memory.waits().is_some_and(|w| !w.tried);
        let next = if waits { due.min(Instant::now() + MOMENT) } else { due };
        tokio::select! {
            _ = tokio::time::sleep_until(next), if shared.by_itself() => {}
            _ = shared.updates.wanted.notified() => due = Instant::now(),
        }
        if !shared.by_itself() {
            continue;
        }
        if due <= Instant::now() {
            let looked = shared.look().await;
            let done = if looked.is_ok() { shared.fetch().await } else { looked };
            due = Instant::now() + if done.is_ok() { EVERY } else { AFTER_TROUBLE };
        }
        if waits && shared.updates.now.lock().phase == Phase::Ready && shared.is_good_moment() {
            let _ = shared.take_over().await;
        }
    }
}
