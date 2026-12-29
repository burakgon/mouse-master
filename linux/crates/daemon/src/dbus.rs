//! The session bus. `Say` and `Said` carry the language of `contract/`, as JSON; the script in KWin says which window is
//! in front.

use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use futures::StreamExt;
use parking_lot::Mutex;
use tokio::sync::{broadcast, watch};
use tokio::time::Instant;
use tracing::{debug, warn};
use zbus::message::Header;
use zbus::object_server::SignalEmitter;

use crate::contract::{Message, Reply, Request};
use crate::devices::{DaemonEvent, DeviceMsg, Shared};
use crate::memory::VERSION;
use crate::window::ActiveApp;

pub const BUS_NAME: &str = "io.github.burakgon.MouseMaster.Daemon";
pub const OBJECT_PATH: &str = "/io/github/burakgon/MouseMaster/Daemon";
pub const TRACKER_INTERFACE: &str = "io.github.burakgon.MouseMaster.WindowTracker1";

/// Changes within this time are told together.
const TOGETHER: Duration = Duration::from_millis(16);
/// So is what the hand does while it moves.
const MOTION: Duration = Duration::from_millis(8);

fn json<T: serde::Serialize>(value: &T) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "null".into())
}

/// Who listens, by its name on the bus, and whether it wants to know what the hand does.
#[derive(Default)]
pub struct Clients(Mutex<HashMap<String, bool>>);

impl Shared {
    fn listens(&self, client: &str, flag: Option<bool>) {
        {
            let mut clients = self.clients.0.lock();
            let monitors = clients.entry(client.to_string()).or_default();
            *monitors = flag.unwrap_or(*monitors);
        }
        self.monitor();
    }

    fn leaves(&self, client: &str) {
        debug!("{client} doesn't listen any more");
        self.clients.0.lock().remove(client);
        self.monitor();
    }

    fn monitor(&self) {
        let wanted = self.clients.0.lock().values().any(|m| *m);
        if self.monitoring.swap(wanted, Ordering::Relaxed) != wanted {
            self.tell_all(|| DeviceMsg::Monitor(wanted));
        }
    }

    /// Whether anybody listens, such as a window.
    pub fn is_heard(&self) -> bool {
        !self.clients.0.lock().is_empty()
    }
}

/// Waits until somebody on the bus has this name, or until nobody has it any more.
pub async fn until(conn: &zbus::Connection, name: &str, is_there: bool) -> zbus::Result<()> {
    let bus = zbus::fdo::DBusProxy::new(conn).await?;
    let mut changes = bus.receive_name_owner_changed_with_args(&[(0, name)]).await?;
    // It may be so already.
    while bus.name_has_owner(name.try_into()?).await? != is_there {
        changes.next().await;
    }
    Ok(())
}

/// Waits until a client has left the bus, and forgets it.
async fn see_off(conn: zbus::Connection, shared: Arc<Shared>, client: String) {
    if let Err(e) = until(&conn, &client, false).await {
        warn!("cannot see when {client} leaves: {e}");
    }
    shared.leaves(&client);
}

/// Closes the window, if there is one. It would have the service come back.
pub async fn close_window(conn: &zbus::Connection) {
    const NAME: &str = "io.github.burakgon.MouseMaster.Window";
    const PATH: &str = "/io/github/burakgon/MouseMaster/Window";
    let closed = async {
        conn.call_method(Some(NAME), PATH, Some("io.github.burakgon.MouseMaster.Window1"), "Leave", &()).await?;
        until(conn, NAME, false).await
    };
    if let Err(e) = tokio::time::timeout(Duration::from_secs(2), closed).await {
        debug!("the window stays: {e}");
    }
}

pub struct DaemonIface {
    pub shared: Arc<Shared>,
    /// Every call is handled in a task of its own, and one can overtake another. What replaces settings as a whole takes
    /// turns, and an older one that comes too late is dropped: by client and by what it is about, the last one's number.
    pub turns: tokio::sync::Mutex<HashMap<(String, String), u32>>,
}

impl DaemonIface {
    async fn answer(&self, request: &str, client: &str, number: u32, conn: &zbus::Connection) -> Reply {
        let request = match serde_json::from_str::<Request>(request) {
            Ok(request) => request,
            Err(e) => return Reply { error: Some(format!("That isn’t understood: {e}")), ..Default::default() },
        };
        debug!("{client}: {request:?}");
        let about = match &request {
            Request::Hello { flag } => {
                if !self.shared.clients.0.lock().contains_key(client) {
                    tokio::spawn(see_off(conn.clone(), self.shared.clone(), client.to_string()));
                }
                self.shared.listens(client, *flag);
                None
            }
            Request::Monitor { flag } => {
                if self.shared.clients.0.lock().contains_key(client) {
                    self.shared.listens(client, Some(*flag));
                }
                None
            }
            Request::SetDeviceConfig { device, .. } | Request::ResetDevice { device } => Some(device.clone()),
            Request::SetGeneral { .. } => Some("general".to_string()),
            _ => None,
        };
        let Some(about) = about else { return self.shared.answer(request).await };
        let mut turns = self.turns.lock().await;
        let last = turns.entry((client.to_string(), about)).or_default();
        if number < *last {
            return Reply { ok: true, ..Default::default() };
        }
        *last = number;
        self.shared.answer(request).await
    }
}

#[zbus::interface(name = "io.github.burakgon.MouseMaster.Daemon2")]
impl DaemonIface {
    #[zbus(property(emits_changed_signal = "const"))]
    fn version(&self) -> &str {
        VERSION
    }

    /// `request` is a `Request` in `contract/types.ts`, and the answer a `Reply`.
    async fn say(
        &self,
        request: &str,
        #[zbus(header)] header: Header<'_>,
        #[zbus(connection)] conn: &zbus::Connection,
    ) -> String {
        let client = header.sender().map(|s| s.to_string()).unwrap_or_default();
        json(&self.answer(request, &client, header.primary().serial_num().get(), conn).await)
    }

    /// `message` is a `Message` in `contract/types.ts`.
    #[zbus(signal)]
    async fn said(emitter: &SignalEmitter<'_>, message: &str) -> zbus::Result<()>;
}

/// Hears from the script in KWin which window is in front.
pub struct TrackerIface {
    pub app_tx: watch::Sender<ActiveApp>,
}

#[zbus::interface(name = "io.github.burakgon.MouseMaster.WindowTracker1")]
impl TrackerIface {
    fn activated(&self, resource_class: &str, desktop_file: &str) {
        let app = ActiveApp::new(resource_class, desktop_file);
        self.app_tx.send_if_modified(|current| std::mem::replace(current, app.clone()) != app);
    }
}

/// Tells clients what happens.
pub async fn tell(conn: zbus::Connection, shared: Arc<Shared>) {
    let mut events = shared.events.subscribe();
    let emitter = match SignalEmitter::new(&conn, OBJECT_PATH) {
        Ok(emitter) => emitter,
        Err(e) => return warn!("cannot tell clients anything: {e}"),
    };
    let say = async |message: &str| {
        if let Err(e) = DaemonIface::said(&emitter, message).await {
            debug!("cannot tell clients: {e}");
        }
    };
    let mut told = String::new();
    let mut state_due: Option<Instant> = None;
    // The motion that wasn't told yet, and when it is.
    let mut moved: Option<(Instant, String, i32, i32)> = None;
    loop {
        let due = [state_due, moved.as_ref().map(|m| m.0)].into_iter().flatten().min();
        let event = tokio::select! {
            biased;
            event = events.recv() => Some(event),
            _ = tokio::time::sleep_until(due.unwrap_or_else(Instant::now)), if due.is_some() => None,
        };
        let now = Instant::now();
        // What the hand has done is told in the order in which it happened.
        let still_moves = matches!(event, Some(Ok(DaemonEvent::Motion { .. } | DaemonEvent::Changed)));
        if let Some((_, device, dx, dy)) = moved.take_if(|m| m.0 <= now || !still_moves) {
            say(&json(&Message::Motion { device: &device, dx, dy })).await;
        }
        match event {
            Some(Ok(DaemonEvent::Changed) | Err(broadcast::error::RecvError::Lagged(_))) => {
                state_due.get_or_insert(now + TOGETHER);
            }
            Some(Ok(_)) if !shared.monitoring() => {}
            Some(Ok(DaemonEvent::Button { device, control, pressed })) => {
                say(&json(&Message::Button { device: &device, control: &control, pressed })).await;
            }
            Some(Ok(DaemonEvent::Gesture { device, control, gesture })) => {
                say(&json(&Message::Gesture { device: &device, control: &control, gesture })).await;
            }
            Some(Ok(DaemonEvent::Motion { device, dx, dy })) => match &mut moved {
                Some((_, of, x, y)) if *of == device => (*x, *y) = (*x + dx, *y + dy),
                _ => moved = Some((now + MOTION, device, dx, dy)),
            },
            Some(Err(broadcast::error::RecvError::Closed)) => return,
            None => {}
        }
        if state_due.take_if(|t| *t <= now).is_some() {
            if !shared.is_heard() {
                told.clear();
                continue;
            }
            let state = json(&Message::State { state: Box::new(shared.state()) });
            if state != told {
                say(&state).await;
                told = state;
            }
        }
    }
}
