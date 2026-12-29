//! Which mice the system knows, and whose they are. Those that speak HID++ belong to their actor in [`super::actor`],
//! which can do most things with the mouse itself. All others are plain ones ([`super::plain`]).

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::ffi::OsStr;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use evdev::{KeyCode, RelativeAxisCode as Rel};
use hidpp::hidraw::{self, Bus, NodeInfo};
use parking_lot::Mutex;
use tokio::sync::{Notify, mpsc};
use tracing::{debug, info};

use super::ear::{Puppet, is_button};
use super::kernel::COPY_PHYS;
use super::snapshot::Transport;
use super::{DeviceMsg, Mailbox, Shared, node, plain};

/// The nodes of a mouse come one after another, and go like that.
const TOGETHER: Duration = Duration::from_millis(150);
/// A mouse of Logitech is asked first whether it speaks HID++.
const ASKED: Duration = Duration::from_millis(1500);
/// At first the system may not be done with giving access: until then nobody has to be asked for it.
const GRACE: Duration = Duration::from_secs(5);

/// What a mouse is, as far as the system knows.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Facts {
    pub vendor: u16,
    pub product: u16,
    pub name: String,
    pub maker: Option<String>,
    pub transport: Transport,
    /// Counts to an inch, if it is one of those that systemd knows.
    pub dpi: Option<u16>,
}

/// One event node of a mouse.
#[derive(Clone)]
pub struct MouseNode {
    pub path: PathBuf,
    /// Where it is plugged in, which all nodes of a mouse have in common.
    pub place: PathBuf,
    /// Behind a receiver whose mice the kernel tells apart: which of them it is.
    pub slot: Option<u8>,
    pub facts: Facts,
    /// Those that it says it has. Many say more than there are.
    pub buttons: BTreeSet<u16>,
    pub wheel: bool,
    /// What it has as a name of its own on the radio.
    pub address: String,
    /// Another program has made it, or it is part of a laptop: there may be no mouse at all.
    pub doubtful: bool,
    /// When it was seen first.
    pub since: Instant,
    pub puppet: Option<Puppet>,
}

impl PartialEq for MouseNode {
    fn eq(&self, other: &MouseNode) -> bool {
        (&self.path, self.since) == (&other.path, other.since)
    }
}

/// Many call themselves something odd, but their number says who made them.
fn brand(vendor: u16) -> Option<&'static str> {
    Some(match vendor {
        0x046D => "Logitech",
        0x05AC | 0x004C => "Apple",
        0x045E => "Microsoft",
        0x1532 => "Razer",
        0x1038 => "SteelSeries",
        0x1B1C => "Corsair",
        0x413C => "Dell",
        0x03F0 => "HP",
        0x17EF => "Lenovo",
        0x0B05 => "ASUS",
        0x1E7D => "Roccat",
        0x047D => "Kensington",
        0x056E => "Elecom",
        0x1AF3 => "Zowie",
        0x0951 => "HyperX",
        0x2516 => "Cooler Master",
        0x145F => "Trust",
        0x09DA => "A4Tech",
        0x258A => "Glorious",
        0x054C => "Sony",
        0x04E8 => "Samsung",
        0x2717 => "Xiaomi",
        0x1462 => "MSI",
        0x0D8C => "Turtle Beach",
        _ => return None,
    })
}

fn says(name: &str, words: &[&str]) -> bool {
    let name = name.to_lowercase();
    words.iter().any(|w| name.contains(w))
}

/// The bits that are set in one of the files in `capabilities/`: words in hexadecimal, the highest first.
fn bits(text: &str) -> BTreeSet<u16> {
    let words = text.split_whitespace().rev().map(|w| u64::from_str_radix(w, 16).unwrap_or(0));
    let set = |(i, word): (usize, u64)| (0..64).filter(move |b| word >> b & 1 == 1).map(move |b| (i * 64 + b) as u16);
    words.enumerate().flat_map(set).collect()
}

/// `800@125 *1600@125`: the one with a star is what it has at first.
fn resolution(text: &str) -> Option<u16> {
    let first = text.split_whitespace().find(|w| w.starts_with('*')).or_else(|| text.split_whitespace().next())?;
    first.trim_start_matches('*').split('@').next()?.parse().ok()
}

fn text(value: Option<&OsStr>) -> String {
    // The database of udev writes some characters as \x20.
    String::from_utf8_lossy(value.unwrap_or_default().as_bytes()).replace("\\x20", " ").trim().to_string()
}

fn is(dev: &udev::Device, property: &str) -> bool {
    dev.property_value(property).is_some_and(|v| v == "1")
}

impl MouseNode {
    /// Only what moves the pointer by how far it is moved itself, and has nothing to type or to touch.
    fn from_udev(dev: &udev::Device) -> Option<MouseNode> {
        let path = dev.devnode()?.to_path_buf();
        let others = ["KEYBOARD", "TOUCHPAD", "TOUCHSCREEN", "TABLET", "JOYSTICK"].map(|k| format!("ID_INPUT_{k}"));
        if !dev.sysname().as_bytes().starts_with(b"event")
            || !is(dev, "ID_INPUT_MOUSE")
            || others.iter().any(|kind| is(dev, kind))
        {
            return None;
        }
        let input = dev.parent_with_subsystem("input").ok()??;
        let attribute = |name: &str| text(input.attribute_value(name));
        let id = |name: &str| u16::from_str_radix(&attribute(name), 16).unwrap_or(0);
        let own_name = attribute("name");
        if attribute("phys").starts_with(COPY_PHYS) || own_name.starts_with("Mouse Master virtual") {
            return None;
        }
        let (keys, axes) = (bits(&attribute("capabilities/key")), bits(&attribute("capabilities/rel")));
        let buttons: BTreeSet<u16> = keys.into_iter().filter(|c| is_button(*c)).collect();
        if !buttons.contains(&KeyCode::BTN_LEFT.0) || !axes.contains(&Rel::REL_X.0) || !axes.contains(&Rel::REL_Y.0) {
            return None;
        }

        let (bus, vendor, product) = (Bus::from_hid_bus(id("id/bustype")), id("id/vendor"), id("id/product"));
        let place = hidraw::place(&input, bus);
        let hid = input.parent_with_subsystem("hid").ok().flatten();
        let property = |name: &str| text(hid.as_ref().and_then(|h| h.property_value(name)));
        let usb = (bus == Bus::Usb).then(|| input.parent_with_subsystem_devtype("usb", "usb_device").ok()?).flatten();
        let of_usb = |name: &str| text(usb.as_ref().and_then(|u| u.attribute_value(name)));
        let behind = hid.as_ref().and_then(|h| h.parent()).is_some_and(|p| p.subsystem().is_some_and(|s| s == "hid"));
        let slot = behind.then(|| property("HID_PHYS").rsplit_once(':')?.1.parse().ok()).flatten();
        let named = [if behind { String::new() } else { of_usb("product") }, property("HID_NAME"), own_name];
        let mut name = named.into_iter().find(|n| !n.is_empty()).unwrap_or_default();
        let maker = brand(vendor).map(str::to_string).or(Some(of_usb("manufacturer")).filter(|m| !m.is_empty()));
        if name.is_empty() {
            name = maker.as_ref().map_or("Mouse".into(), |m| format!("{m} mouse"));
        }
        let transport = match bus {
            Bus::Bluetooth => Transport::Bluetooth,
            _ if behind || says(&name, &["receiver", "dongle", "2.4g", "wireless", "nano"]) => Transport::Receiver,
            _ => Transport::Usb,
        };
        let made_up = input.syspath().starts_with("/sys/devices/virtual/input");
        Some(MouseNode {
            path,
            place,
            slot,
            facts: Facts {
                vendor,
                product,
                name,
                maker,
                transport,
                dpi: resolution(&text(dev.property_value("MOUSE_DPI"))),
            },
            buttons,
            wheel: axes.contains(&Rel::REL_WHEEL.0),
            address: attribute("uniq"),
            doubtful: made_up || !matches!(bus, Bus::Usb | Bus::Bluetooth),
            since: Instant::now(),
            puppet: None,
        })
    }

    /// Stands for a mouse that isn't there.
    pub fn puppet(facts: Facts, buttons: u16) -> (MouseNode, Puppet) {
        let puppet = Puppet::default();
        let place = PathBuf::from(format!("/puppet/{:04x}-{:04x}", facts.vendor, facts.product));
        let node = MouseNode {
            path: place.join("event"),
            place,
            slot: None,
            facts,
            buttons: (0..buttons).map(|n| KeyCode::BTN_LEFT.0 + n).collect(),
            wheel: true,
            address: String::new(),
            doubtful: false,
            since: Instant::now(),
            puppet: Some(puppet.clone()),
        };
        (node, puppet)
    }

    fn is_allowed(&self) -> bool {
        let Ok(path) = std::ffi::CString::new(self.path.as_os_str().as_bytes()) else { return false };
        unsafe { libc::access(path.as_ptr(), libc::R_OK | libc::W_OK) == 0 }
    }
}

/// Something to type or to touch is plugged in at the same place. Some of these have a node for a mouse as well, that
/// never says anything.
fn has_other_nodes(place: &Path) -> bool {
    let find = || -> std::io::Result<bool> {
        let mut all = udev::Enumerator::new()?;
        all.match_subsystem("input")?;
        let mut there = all.scan_devices()?.filter(|d| d.syspath().starts_with(place));
        Ok(there.any(|d| is(&d, "ID_INPUT_KEYBOARD") || is(&d, "ID_INPUT_TOUCHPAD")))
    };
    find().unwrap_or(false)
}

// ---------------------------------------------------------------- whose they are

enum Claim {
    /// Nobody knows yet whether there is a mouse that speaks HID++.
    Open,
    /// There is. `points`: it isn't a keyboard.
    Taken { by: Mailbox, points: bool },
}

/// Something that may speak HID++: where it is plugged in, the number that it has there, and through which node.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct Spot {
    place: PathBuf,
    index: u8,
    node: PathBuf,
}

/// A receiver itself has this number, for as long as it hasn't said yet what belongs to it.
pub const RECEIVER: u8 = 0;

impl Spot {
    pub fn new(info: &NodeInfo, index: u8) -> Spot {
        Spot { place: info.place.clone(), index, node: info.devnode.clone() }
    }
}

/// What HID++ takes care of.
#[derive(Default)]
pub struct Claims {
    all: Mutex<BTreeMap<Spot, Claim>>,
    changed: Notify,
}

enum Owner {
    Nobody,
    Unknown,
    Actor(Mailbox),
}

impl Claims {
    /// It is being asked.
    pub fn ask(&self, spot: Spot) {
        self.all.lock().insert(spot, Claim::Open);
        self.changed.notify_one();
    }

    pub fn take(&self, spot: Spot, by: &Mailbox, points: bool) {
        self.all.lock().insert(spot, Claim::Taken { by: by.clone(), points });
        self.changed.notify_one();
    }

    /// It doesn't speak HID++, or it is gone.
    pub fn leave(&self, spot: &Spot) {
        if self.all.lock().remove(spot).is_some() {
            self.changed.notify_one();
        }
    }

    fn owner(&self, node: &MouseNode) -> Owner {
        let all = self.all.lock();
        let mut here: BTreeMap<u8, &Claim> = BTreeMap::new();
        for (spot, claim) in all.iter().filter(|(spot, _)| spot.place == node.place) {
            // It can be asked through more than one node.
            if matches!(claim, Claim::Taken { .. }) || !here.contains_key(&spot.index) {
                here.insert(spot.index, claim);
            }
        }
        let of = |claim: Option<&&Claim>| match claim {
            Some(Claim::Taken { by, .. }) => Owner::Actor(by.clone()),
            Some(Claim::Open) => Owner::Unknown,
            None => Owner::Nobody,
        };
        if here.contains_key(&hidpp::DEVICE_INDEX_SELF) {
            return of(here.get(&hidpp::DEVICE_INDEX_SELF));
        }
        if here.contains_key(&RECEIVER) {
            return Owner::Unknown;
        }
        if let Some(slot) = node.slot {
            return of(here.get(&slot));
        }
        // One node for all that belongs to a receiver: only if there is one mouse it can be said whose it is.
        let mice: Vec<&&Claim> = here.values().filter(|c| !matches!(c, Claim::Taken { points: false, .. })).collect();
        if mice.len() > 1 { Owner::Unknown } else { of(mice.first().copied()) }
    }
}

// ---------------------------------------------------------------- finding them

pub enum Change {
    Here(MouseNode),
    Gone(PathBuf),
}

struct Plain {
    mailbox: Mailbox,
    id: String,
    nodes: Vec<MouseNode>,
}

struct Mice {
    shared: Arc<Shared>,
    nodes: BTreeMap<PathBuf, MouseNode>,
    /// Those that may be opened.
    allowed: HashSet<PathBuf>,
    /// Since then we have the seat.
    back: Instant,
    plain: BTreeMap<(PathBuf, Option<u8>), Plain>,
    /// What the actors know that speak HID++.
    given: Vec<(Mailbox, Vec<MouseNode>)>,
}

/// Follows the mice of the system.
pub async fn run(shared: Arc<Shared>) {
    let (tx, rx) = mpsc::unbounded_channel();
    node::follow("input", move |dev, here| {
        let change = match here {
            true => MouseNode::from_udev(dev).map(Change::Here),
            false => dev.devnode().map(|path| Change::Gone(path.to_path_buf())),
        };
        change.is_none_or(|change| tx.send(change).is_ok())
    });
    follow(shared, rx).await;
}

/// Gives every node to whom it belongs, and keeps a task for each plain mouse.
pub async fn follow(shared: Arc<Shared>, mut changes: mpsc::UnboundedReceiver<Change>) {
    let mut present = shared.present.clone();
    let mut mice = Mice {
        shared: shared.clone(),
        nodes: BTreeMap::new(),
        allowed: HashSet::new(),
        back: Instant::now(),
        plain: BTreeMap::new(),
        given: Vec::new(),
    };
    let mut due: Option<Instant> = None;
    loop {
        tokio::select! {
            change = changes.recv() => match change {
                Some(Change::Here(node)) => mice.here(node),
                Some(Change::Gone(path)) => mice.gone(&path),
                None => return,
            },
            _ = shared.claims.changed.notified() => {}
            changed = present.changed() => {
                if changed.is_err() {
                    return;
                }
                mice.start_over();
            }
            _ = tokio::time::sleep_until(due.unwrap_or_else(Instant::now).into()), if due.is_some() => {
                due = mice.arrange();
                continue;
            }
        }
        let soon = Instant::now() + TOGETHER;
        due = Some(due.map_or(soon, |due| due.min(soon)));
    }
}

impl Mice {
    fn here(&mut self, node: MouseNode) {
        // A change of the rules is told like a new one.
        if !self.nodes.contains_key(&node.path) {
            debug!("{} is {} {:?}", node.path.display(), node.facts.name, node.slot);
            self.nodes.insert(node.path.clone(), node);
        }
    }

    fn gone(&mut self, path: &Path) {
        self.nodes.remove(path);
        self.allowed.remove(path);
        self.shared.set_denied(path, false);
    }

    /// Whoever has the seat has the access. Once it is ours again, everybody gets their nodes anew.
    fn start_over(&mut self) {
        self.back = Instant::now();
        self.allowed.clear();
        self.given.clear();
        self.plain.values_mut().for_each(|mouse| mouse.nodes.clear());
    }

    /// Says when to look again, if something isn't clear yet.
    fn arrange(&mut self) -> Option<Instant> {
        if !*self.shared.present.borrow() {
            return None;
        }
        let now = Instant::now();
        let mut again: Vec<Instant> = Vec::new();
        for node in self.nodes.values() {
            if node.puppet.is_some() || self.allowed.contains(&node.path) || node.is_allowed() {
                self.allowed.insert(node.path.clone());
                self.shared.set_denied(&node.path, false);
            } else {
                let waited = now - node.since.max(self.back);
                if waited > GRACE {
                    self.shared.set_denied(&node.path, true);
                }
                again.push(now + if waited > GRACE { GRACE } else { Duration::from_secs(1) });
            }
        }

        let mut plain: BTreeMap<(PathBuf, Option<u8>), Vec<MouseNode>> = BTreeMap::new();
        let mut given: Vec<(Mailbox, Vec<MouseNode>)> = Vec::new();
        for node in self.nodes.values() {
            let allowed = self.allowed.contains(&node.path);
            match self.shared.claims.owner(node) {
                Owner::Actor(by) if allowed => match given.iter_mut().find(|g| g.0.same_channel(&by)) {
                    Some((_, nodes)) => nodes.push(node.clone()),
                    None => given.push((by, vec![node.clone()])),
                },
                Owner::Actor(_) | Owner::Unknown => {}
                Owner::Nobody => {
                    let asked = node.since + ASKED;
                    if hidraw::is_logitech(node.facts.vendor, node.facts.product) && now < asked {
                        again.push(asked);
                    } else {
                        let nodes = plain.entry((node.place.clone(), node.slot)).or_default();
                        nodes.extend(allowed.then(|| node.clone()));
                    }
                }
            }
        }
        for (by, _) in self.given.iter().filter(|old| !given.iter().any(|new| new.0.same_channel(&old.0))) {
            let _ = by.send(DeviceMsg::Nodes(Vec::new()));
        }
        for (by, nodes) in &given {
            if !self.given.iter().any(|old| old.0.same_channel(by) && old.1 == *nodes) {
                let _ = by.send(DeviceMsg::Nodes(nodes.clone()));
            }
        }
        self.given = given;

        self.plain.retain(|key, mouse| {
            let stays = plain.contains_key(key) && !mouse.mailbox.is_closed();
            if !stays {
                let _ = mouse.mailbox.send(DeviceMsg::Shutdown);
            }
            stays
        });
        for (key, nodes) in plain.into_iter().filter(|(_, nodes)| !nodes.is_empty()) {
            if let Some(mouse) = self.plain.get_mut(&key) {
                if mouse.nodes != nodes {
                    let _ = mouse.mailbox.send(DeviceMsg::Nodes(nodes.clone()));
                    mouse.nodes = nodes;
                }
                continue;
            }
            let facts = &nodes[0].facts;
            // The same at every start. A second one of the same kind needs a name of its own.
            let first = format!("plain-{:04x}-{:04x}", facts.vendor, facts.product);
            let mut names = std::iter::once(first.clone()).chain((2..).map(|n| format!("{first}-{n}")));
            let id = names.find(|id| !self.plain.values().any(|p| p.id == *id)).unwrap_or(first);
            let doubtful = nodes.iter().all(|n| n.doubtful)
                || (!says(&facts.name, &["mouse", "trackball"]) && has_other_nodes(&key.0));
            info!("{} ({id}) {}", facts.name, if doubtful { "may be a mouse" } else { "is here" });
            let mailbox = plain::spawn(self.shared.clone(), id.clone(), nodes.clone(), doubtful);
            self.plain.insert(key, Plain { mailbox, id, nodes });
        }
        again.into_iter().min()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_a_node_can_say() {
        // A mouse with five buttons: `capabilities/key` and `capabilities/rel`.
        let buttons = bits("1f0000 0 0 0 0");
        assert_eq!(buttons.iter().copied().collect::<Vec<_>>(), [0x110, 0x111, 0x112, 0x113, 0x114]);
        assert_eq!(bits("903"), [0, 1, 8, 11].into());
        assert_eq!(
            (resolution("800@125 *1600@125"), resolution("1000@1000"), resolution("")),
            (Some(1600), Some(1000), None)
        );
    }

    #[test]
    fn whose_a_node_is() {
        let claims = Claims::default();
        let (a, _rx) = mpsc::unbounded_channel();
        let (b, _rx) = mpsc::unbounded_channel();
        let (mut node, _) = MouseNode::puppet(Facts::default(), 5);
        let spot = |index| Spot { place: node.place.clone(), index, node: "/dev/hidraw0".into() };
        let (alone, receiver, first, second) = (spot(0xFF), spot(RECEIVER), spot(1), spot(2));
        let owner = |node: &MouseNode| match claims.owner(node) {
            Owner::Nobody => "nobody",
            Owner::Unknown => "unknown",
            Owner::Actor(by) if by.same_channel(&a) => "a",
            Owner::Actor(_) => "b",
        };
        assert_eq!(owner(&node), "nobody");
        // Plugged in by itself.
        claims.ask(alone.clone());
        assert_eq!(owner(&node), "unknown");
        claims.take(alone.clone(), &a, true);
        claims.ask(Spot { node: "/dev/hidraw1".into(), ..alone.clone() });
        assert_eq!(owner(&node), "a", "the other node has nothing to say");
        claims.all.lock().clear();
        // A receiver with one node for everything.
        claims.ask(receiver.clone());
        claims.take(first, &a, true);
        assert_eq!(owner(&node), "unknown");
        claims.leave(&receiver);
        claims.take(second.clone(), &b, false);
        assert_eq!(owner(&node), "a", "the other one is a keyboard");
        claims.take(second, &b, true);
        assert_eq!(owner(&node), "unknown", "nobody can say which of the two it is");
        // The kernel tells them apart.
        node.slot = Some(2);
        assert_eq!(owner(&node), "b");
        node.slot = Some(3);
        assert_eq!(owner(&node), "nobody");
        // It belongs to another place.
        node.place = "/elsewhere".into();
        assert_eq!(owner(&node), "nobody");
    }
}
