//! The mice: those that speak HID++ ([`node`], [`actor`]) and all others ([`mice`], [`plain`]), with one task for each.

pub mod actor;
pub mod ear;
pub mod hand;
pub mod kernel;
pub mod mice;
pub mod node;
pub mod plain;
pub mod power;
pub mod snapshot;

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use parking_lot::{Mutex, RwLock};
use tokio::sync::{Notify, broadcast, mpsc, oneshot, watch};

use crate::actions::exec::{DeviceRequest, Executor};
use crate::config::ConfigStore;
use crate::conflicts::Conflict;
use crate::dbus::Clients;
use crate::memory::Memory;
use crate::notify::Notifier;
use crate::updates::Updates;
use crate::window::ActiveApp;
use ear::Heard;
use mice::{Claims, MouseNode};
use snapshot::{Charge, DeviceSnapshot};

/// What clients are told.
#[derive(Debug, Clone)]
pub enum DaemonEvent {
    /// Something in the state is different now.
    Changed,
    /// A control was pressed or released.
    Button { device: String, control: String, pressed: bool },
    /// Raw motion while a gesture button is held (only while monitoring).
    Motion { device: String, dx: i32, dy: i32 },
    /// A gesture was recognised.
    Gesture { device: String, control: String, gesture: &'static str },
}

/// What a client asks of one device, and wants to know the outcome of.
#[derive(Debug)]
pub enum Command {
    SwitchHost(u8),
    SetHostName(u8, String),
    PlayHaptic(String),
}

pub type Outcome = Result<(), String>;

pub enum DeviceMsg {
    Report(hidpp::Report),
    /// The receiver reported the device going on- or offline.
    Online(bool),
    /// Its event nodes, as far as they may be opened.
    Nodes(Vec<MouseNode>),
    Heard(Heard),
    Battery(Option<Charge>),
    Command(Command, oneshot::Sender<Outcome>),
    /// Something an action asks for.
    Do(DeviceRequest),
    /// What is set for it, or for all, may be different now.
    Configure,
    /// The node went away.
    Shutdown,
    /// The service is exiting: restore native behaviour, then acknowledge.
    Stop(oneshot::Sender<()>),
    /// A client started or stopped watching live input (press highlighting).
    Monitor(bool),
    /// Another program may have changed the device: read it back and apply
    /// the configuration again.
    Resync,
}

pub type Mailbox = mpsc::UnboundedSender<DeviceMsg>;

struct Entry {
    snapshot: Arc<DeviceSnapshot>,
    mailbox: Option<Mailbox>,
}

/// All devices that were ever seen, connected or not.
#[derive(Default)]
pub struct Registry {
    entries: RwLock<BTreeMap<String, Entry>>,
}

impl Registry {
    pub fn publish(&self, snapshot: DeviceSnapshot, mailbox: &Mailbox) {
        let entry = Entry { snapshot: Arc::new(snapshot), mailbox: Some(mailbox.clone()) };
        self.entries.write().insert(entry.snapshot.id.clone(), entry);
    }

    /// A device that is known from before.
    pub fn remember(&self, snapshot: DeviceSnapshot) {
        let entry = Entry { snapshot: Arc::new(snapshot.away()), mailbox: None };
        self.entries.write().entry(entry.snapshot.id.clone()).or_insert(entry);
    }

    /// Marks a device as disconnected, keeping it listed.
    pub fn detach(&self, id: &str, mailbox: &Mailbox) {
        if let Some(entry) = self.entries.write().get_mut(id)
            && entry.mailbox.as_ref().is_some_and(|m| m.same_channel(mailbox))
        {
            entry.mailbox = None;
            entry.snapshot = Arc::new((*entry.snapshot).clone().away());
        }
    }

    pub fn snapshots(&self) -> Vec<Arc<DeviceSnapshot>> {
        self.entries.read().values().map(|e| e.snapshot.clone()).collect()
    }

    pub fn snapshot(&self, id: &str) -> Option<Arc<DeviceSnapshot>> {
        self.entries.read().get(id).map(|e| e.snapshot.clone())
    }

    pub fn mailbox(&self, id: &str) -> Option<Mailbox> {
        self.entries.read().get(id).and_then(|e| e.mailbox.clone())
    }

    pub fn remove(&self, id: &str) {
        self.entries.write().remove(id);
    }

    pub fn mailboxes(&self) -> Vec<Mailbox> {
        self.entries.read().values().filter_map(|e| e.mailbox.clone()).collect()
    }
}

/// State shared by all device actors and the D-Bus service.
pub struct Shared {
    pub config: ConfigStore,
    pub executor: Executor,
    pub notifier: Notifier,
    pub registry: Registry,
    pub claims: Claims,
    pub events: broadcast::Sender<DaemonEvent>,
    /// The buttons that are held: of which mouse, and which one.
    pub down: Mutex<HashSet<(String, String)>>,
    pub updates: Updates,
    pub active_app: watch::Receiver<ActiveApp>,
    /// Whether the desktop says which app that is.
    pub follows_apps: watch::Receiver<bool>,
    /// False while another user's session has the seat.
    pub present: watch::Receiver<bool>,
    pub clients: Clients,
    /// One of them wants to know what the hand does.
    pub monitoring: AtomicBool,
    /// Running programs that also take mice over.
    pub conflicts: Mutex<Vec<Conflict>>,
    /// Nodes of mice that may not be opened yet.
    pub denied: Mutex<BTreeSet<PathBuf>>,
    pub memory: Memory,
    /// Somebody asked the service to quit.
    pub quit: Notify,
}

impl Shared {
    pub fn emit(&self, event: DaemonEvent) {
        let _ = self.events.send(event);
    }

    pub fn monitoring(&self) -> bool {
        self.monitoring.load(Ordering::Relaxed)
    }

    /// Whether actions can send input. Without an input sink (demo mode)
    /// actions are only logged, which counts as available.
    pub fn input_available(&self) -> bool {
        self.executor.input().is_none_or(|i| i.available())
    }

    /// Tells every device.
    pub fn tell_all(&self, msg: impl Fn() -> DeviceMsg) {
        for mailbox in self.registry.mailboxes() {
            let _ = mailbox.send(msg());
        }
    }

    pub fn set_denied(&self, node: &Path, denied: bool) {
        let changed = match denied {
            true => self.denied.lock().insert(node.to_path_buf()),
            false => self.denied.lock().remove(node),
        };
        if changed {
            self.emit(DaemonEvent::Changed);
        }
    }

    /// Sends a command to a device and waits for the outcome.
    pub async fn command(&self, id: &str, command: Command) -> Outcome {
        const AWAY: &str = "This mouse isn’t connected.";
        let mailbox = self.registry.mailbox(id).ok_or(AWAY)?;
        let (tx, rx) = oneshot::channel();
        mailbox.send(DeviceMsg::Command(command, tx)).map_err(|_| AWAY)?;
        rx.await.map_err(|_| AWAY)?
    }
}
