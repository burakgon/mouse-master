//! hidraw node discovery (udev) and per-node tasks that route HID++ traffic
//! to device actors.

use std::collections::{HashMap, HashSet};
use std::os::fd::AsRawFd;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use hidpp::hidraw::{self, NodeInfo};
use hidpp::receiver::{self, Receiver, ReceiverEvent};
use hidpp::{Channel, DEVICE_INDEX_SELF};
use tokio::sync::mpsc;
use tracing::{debug, info, warn};

use super::mice::{RECEIVER, Spot};
use super::snapshot::{Connection, Transport};
use super::{DeviceMsg, Mailbox, Shared, actor};

#[derive(Debug)]
enum NodeEvent {
    Added(NodeInfo),
    Exited(PathBuf),
}

fn interesting(info: &NodeInfo) -> bool {
    info.is_logitech() && info.reports.is_hidpp() && !info.is_dj_child
}

/// Tells about every device of a subsystem that is there or comes (true), changes (true again) or goes (false), until
/// `each` says that nobody listens any more. In a thread of its own, since libudev isn't thread safe.
pub fn follow(subsystem: &'static str, mut each: impl FnMut(&udev::Device, bool) -> bool + Send + 'static) {
    let mut follow = move || -> std::io::Result<()> {
        // First whoever comes, or one could be missed in between.
        let socket = udev::MonitorBuilder::new()?.match_subsystem(subsystem)?.listen()?;
        let mut all = udev::Enumerator::new()?;
        all.match_subsystem(subsystem)?;
        if !all.scan_devices()?.all(|dev| each(&dev, true)) {
            return Ok(());
        }
        loop {
            let mut pfd = libc::pollfd { fd: socket.as_raw_fd(), events: libc::POLLIN, revents: 0 };
            if unsafe { libc::poll(&mut pfd, 1, -1) } < 0 {
                match std::io::Error::last_os_error() {
                    e if e.kind() == std::io::ErrorKind::Interrupted => continue,
                    e => return Err(e),
                }
            }
            for event in socket.iter() {
                let here = !matches!(event.event_type(), udev::EventType::Remove | udev::EventType::Unbind);
                if !each(&event.device(), here) {
                    return Ok(());
                }
            }
        }
    };
    let thread = std::thread::Builder::new().name(format!("udev {subsystem}")).spawn(move || {
        if let Err(e) = follow() {
            warn!("cannot follow what is plugged in ({subsystem}): {e}");
        }
    });
    if let Err(e) = thread {
        warn!("cannot follow what is plugged in: {e}");
    }
}

/// Keeps one task running for each node that speaks HID++.
pub async fn run(shared: Arc<Shared>) {
    let (tx, mut rx) = mpsc::unbounded_channel();
    let found = tx.clone();
    follow("hidraw", move |dev, here| match NodeInfo::from_udev(dev).filter(|info| here && interesting(info)) {
        Some(info) => found.send(NodeEvent::Added(info)).is_ok(),
        None => true,
    });
    let mut active: HashSet<PathBuf> = HashSet::new();
    while let Some(event) = rx.recv().await {
        match event {
            NodeEvent::Added(info) => {
                if !active.insert(info.devnode.clone()) {
                    continue;
                }
                let shared = shared.clone();
                let tx = tx.clone();
                let receiver = receiver::receiver_model(info.vendor_id, info.product_id).is_some();
                let spot = Spot::new(&info, if receiver { RECEIVER } else { DEVICE_INDEX_SELF });
                shared.claims.ask(spot.clone());
                tokio::spawn(async move {
                    let path = info.devnode.clone();
                    run_node(shared.clone(), info).await;
                    shared.claims.leave(&spot);
                    let _ = tx.send(NodeEvent::Exited(path));
                });
            }
            NodeEvent::Exited(path) => {
                active.remove(&path);
            }
        }
    }
}

/// Access is granted by udev to the active session: right after boot or a user switch that can take a little while, and
/// without our rules it only comes once they are installed. So a node that is denied is tried for as long as it is there.
async fn open_with_retry(shared: &Shared, info: &NodeInfo) -> Option<(Channel, hidpp::EventReceiver)> {
    let mut denied = 0u32;
    let mut failed = 0u32;
    loop {
        match Channel::open(info.clone()) {
            Ok(c) => {
                shared.set_denied(&info.devnode, false);
                return Some(c);
            }
            Err(hidpp::Error::Io(e)) if e.kind() == std::io::ErrorKind::PermissionDenied => {
                denied += 1;
                if denied == 5 {
                    warn!("no permission to open {}: the udev rules are missing", info.devnode.display());
                    shared.set_denied(&info.devnode, true);
                }
                tokio::time::sleep(Duration::from_secs(if denied < 5 { 1 } else { 2 })).await;
            }
            Err(e) => {
                failed += 1;
                if failed == 5 || !info.devnode.exists() {
                    debug!("cannot open {}: {e}", info.devnode.display());
                    shared.set_denied(&info.devnode, false);
                    return None;
                }
                tokio::time::sleep(Duration::from_millis(300 * failed as u64)).await;
            }
        }
    }
}

async fn run_node(shared: Arc<Shared>, info: NodeInfo) {
    info!(
        "node {} {:04x}:{:04x} {:?} \"{}\"",
        info.devnode.display(),
        info.vendor_id,
        info.product_id,
        info.bus,
        info.name
    );
    let Some((channel, mut events)) = open_with_retry(&shared, &info).await else { return };
    match receiver::receiver_model(info.vendor_id, info.product_id) {
        Some(model) => run_receiver(shared, channel, &mut events, model).await,
        None => run_direct(shared, channel, &mut events).await,
    }
    debug!("node {} finished", info.devnode.display());
}

async fn run_direct(shared: Arc<Shared>, channel: Channel, events: &mut hidpp::EventReceiver) {
    let bluetooth = channel.info().bus == hidraw::Bus::Bluetooth;
    let transport = if bluetooth { Transport::Bluetooth } else { Transport::Usb };
    let connection = Connection { transport, receiver_name: None };
    let mailbox = actor::spawn(shared, channel, DEVICE_INDEX_SELF, connection);
    while let Some(report) = events.recv().await {
        if mailbox.send(DeviceMsg::Report(report)).is_err() {
            // The actor gave up (not a HID++ 2.0 device); keep draining until the node goes away.
            while events.recv().await.is_some() {}
            return;
        }
    }
    let _ = mailbox.send(DeviceMsg::Shutdown);
}

async fn run_receiver(
    shared: Arc<Shared>,
    channel: Channel,
    events: &mut hidpp::EventReceiver,
    model: receiver::ReceiverModel,
) {
    let rx = Receiver::new(channel.clone(), model);
    let serial = rx.serial().await.ok();
    info!("{} {}", model.name, serial.as_deref().unwrap_or(""));
    if let Err(e) = rx.enable_notifications().await {
        warn!("{}: cannot enable notifications: {e}", model.name);
    }
    let connection = Connection { transport: Transport::Receiver, receiver_name: Some(model.name.to_string()) };
    let mut slots: HashMap<u8, Mailbox> = HashMap::new();
    let spawn_slot = |slot: u8, slots: &mut HashMap<u8, Mailbox>| {
        let mailbox = actor::spawn(shared.clone(), channel.clone(), slot, connection.clone());
        slots.insert(slot, mailbox);
    };
    // Ask for a connection notification for every paired device.
    if let Err(e) = rx.trigger_device_arrival().await {
        warn!("{}: cannot list paired devices: {e}", model.name);
    }
    {
        // They come at once. What hasn't come by then isn't there.
        let (shared, spot) = (shared.clone(), Spot::new(channel.info(), RECEIVER));
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_secs(1)).await;
            shared.claims.leave(&spot);
        });
    }
    while let Some(report) = events.recv().await {
        if let Some(event) = receiver::decode_event(&report) {
            match event {
                ReceiverEvent::Connection { slot, online, wireless_pid, kind, .. } => {
                    debug!("receiver: slot {slot} {:04x} {kind:?} online={online}", wireless_pid);
                    if !(1..=6).contains(&slot) {
                        continue;
                    }
                    match slots.get(&slot) {
                        Some(mailbox) if !mailbox.is_closed() => {
                            let _ = mailbox.send(DeviceMsg::Online(online));
                        }
                        _ => {
                            spawn_slot(slot, &mut slots);
                            if !online {
                                if let Some(m) = slots.get(&slot) {
                                    let _ = m.send(DeviceMsg::Online(false));
                                }
                            }
                        }
                    }
                }
                ReceiverEvent::Unpaired { slot } => {
                    if let Some(mailbox) = slots.remove(&slot) {
                        let _ = mailbox.send(DeviceMsg::Shutdown);
                    }
                }
            }
            continue;
        }
        let index = report.device_index();
        if let Some(mailbox) = slots.get(&index) {
            let _ = mailbox.send(DeviceMsg::Report(report));
        }
    }
    for (_, mailbox) in slots {
        let _ = mailbox.send(DeviceMsg::Shutdown);
    }
}

/// Runs a simulated node through the same code paths as real hardware (demo mode, tests).
pub fn spawn_sim(shared: Arc<Shared>, topology: hidpp::sim::Topology) -> std::io::Result<hidpp::sim::SimHandle> {
    let (fd, info, handle) = hidpp::sim::spawn(topology)?;
    let hidraw = hidpp::hidraw::Hidraw::from_fd(fd, &info.devnode)?;
    let model = receiver::receiver_model(info.vendor_id, info.product_id);
    let (channel, mut events) = Channel::with_hidraw(hidraw, info);
    tokio::spawn(async move {
        match model {
            Some(model) => run_receiver(shared, channel, &mut events, model).await,
            None => run_direct(shared, channel, &mut events).await,
        }
    });
    Ok(handle)
}
