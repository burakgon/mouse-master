//! Hears a mouse through its event nodes, and takes it over where something is set that can't be done otherwise: then
//! the desktop gets what it says from a copy that looks the same to it, except for what something else happens with.
//!
//! Every node has a thread that does nothing else, so that nothing can hold the pointer up. If that thread or the whole
//! service ends, however it does, the kernel closes the node and the copy: it lets go of every button that is down on
//! the copy, and the mouse is as it came.

use std::collections::{BTreeMap, BTreeSet};
use std::io;
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::path::PathBuf;
use std::sync::{Arc, mpsc};
use std::time::{Duration, Instant};

use evdev::raw_stream::RawDevice;
use evdev::{EventType, InputEvent, KeyCode, RelativeAxisCode as Rel, SynchronizationCode};
use parking_lot::Mutex;
use tracing::{debug, info, warn};

use super::kernel::{copy_of, down, listen_to, read, write};
use super::mice::MouseNode;
use super::snapshot::Control;
use super::{DeviceMsg, Mailbox};
use crate::actions::{Action, MouseButton};
use crate::config::{Bindings, DeviceConfig, General};
use crate::input::WHEEL_UNIT;

/// How long the desktop may take to find a new copy.
const FOUND: Duration = Duration::from_millis(500);
/// A copy is kept for a while after it was needed, in case it is needed again.
const KEPT: Duration = Duration::from_secs(3);
const AGAIN: Duration = Duration::from_secs(2);

/// What happens with what a mouse says.
#[derive(Debug, Clone, PartialEq)]
pub struct Plan {
    /// Something is set that the mouse has to be taken over for, now or while another app is in front.
    pub take: bool,
    /// Buttons that the desktop doesn't see, and whether the pointer rests while one of them is held.
    pub buttons: BTreeMap<u16, bool>,
    /// How much of the motion gets through.
    pub pointer: f64,
    /// How much of the wheel does; below zero the other way round.
    pub wheel: f64,
    pub tilt: f64,
}

impl Default for Plan {
    fn default() -> Plan {
        Plan { take: false, buttons: BTreeMap::new(), pointer: 1.0, wheel: 1.0, tilt: 1.0 }
    }
}

/// What is done here, and not by the mouse itself.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Own {
    pub buttons: BTreeSet<u16>,
    pub pointer_speed: bool,
    pub scroll_speed: bool,
    pub invert_scroll: bool,
    /// The wheel to the side goes along with the other one, and has no settings of its own.
    pub tilt: bool,
}

impl Plan {
    /// `now`: what the buttons do while this app is in front.
    pub fn new(own: &Own, now: &Bindings, config: &DeviceConfig, general: &General) -> Plan {
        if general.paused {
            return Plan::default();
        }
        let taken = |bindings: &Bindings| -> BTreeMap<u16, bool> {
            let wanted = bindings.buttons.iter().filter_map(|(key, action)| Some((code(key)?, action)));
            wanted
                .filter(|(code, action)| own.buttons.contains(code) && !is_native(*code, action))
                .map(|(code, action)| (code, action.needs_motion()))
                .collect()
        };
        let s = &config.settings;
        let pointer = s.pointer_speed.filter(|_| own.pointer_speed).unwrap_or(1.0);
        let sign = if own.invert_scroll && s.invert_scroll == Some(true) { -1.0 } else { 1.0 };
        let wheel = s.scroll_speed.filter(|_| own.scroll_speed).unwrap_or(1.0) * sign;
        let mut all = config.all_bindings().take(if general.app_profiles { usize::MAX } else { 1 });
        Plan {
            take: pointer != 1.0 || wheel != 1.0 || all.any(|b| !taken(b).is_empty()),
            buttons: taken(now),
            pointer,
            wheel,
            tilt: if own.tilt { wheel } else { 1.0 },
        }
    }
}

/// It does what the button does by itself.
fn is_native(code: u16, action: &Action) -> bool {
    !action.needs_divert() || action.mouse_button().is_some_and(|b| b.code().0 == code)
}

const FIRST: u16 = KeyCode::BTN_LEFT.0;
const NAMED: [(MouseButton, &str); 5] = [
    (MouseButton::Left, "left"),
    (MouseButton::Right, "right"),
    (MouseButton::Middle, "middle"),
    (MouseButton::Back, "back"),
    (MouseButton::Forward, "forward"),
];

pub fn is_button(code: u16) -> bool {
    (FIRST..FIRST + 16).contains(&code)
}

/// What a button is called in the settings.
pub fn key(code: u16) -> String {
    match NAMED.iter().find(|n| n.0.code().0 == code) {
        Some((_, key)) => key.to_string(),
        None => format!("button-{}", code - FIRST + 1),
    }
}

/// How the window shows it.
pub fn control(code: u16) -> Control {
    let key = key(code);
    let role = NAMED.iter().any(|n| n.1 == key).then(|| key.clone());
    let mut name = key.replace('-', " ");
    name[..1].make_ascii_uppercase();
    if role.is_some() {
        name += " button";
    }
    Control { key, name, role, gestures: true }
}

pub fn code(key: &str) -> Option<u16> {
    let named = NAMED.iter().find(|n| n.1 == key).map(|n| n.0.code().0);
    let numbered = || key.strip_prefix("button-")?.parse::<u16>().ok().filter(|n| (6..=16).contains(n));
    named.or_else(|| Some(FIRST + numbered()? - 1))
}

/// What the hand does, as far as somebody has to know.
#[derive(Debug)]
pub enum Heard {
    /// `taken`: the desktop hasn't seen it.
    Button {
        code: u16,
        pressed: bool,
        taken: bool,
    },
    /// While the pointer rests.
    Motion {
        dx: i32,
        dy: i32,
    },
    /// Why the mouse can't be taken over, or that it can again.
    Trouble(Option<String>),
    Gone,
}

/// Passes on a part of something that is counted in whole numbers. What is left counts the next time.
#[derive(Debug, Default)]
struct Part(f64);

impl Part {
    fn of(&mut self, value: i32, factor: f64, least: f64) -> i32 {
        let exact = value as f64 * factor + self.0;
        // Ten times 0.3 is a little less than 3 to a computer.
        let whole = (exact + 1e-9_f64.copysign(exact)).trunc();
        let whole = if whole.abs() < least { 0.0 } else { whole };
        self.0 = exact - whole;
        whole as i32
    }
}

#[derive(Debug, Default)]
struct Wheel {
    /// It says how far it was turned in 120ths of a notch, and not only whole notches.
    fine: bool,
    rest: Part,
    notch: i32,
}

impl Wheel {
    fn turn(&mut self, codes: (Rel, Rel), is_fine: bool, value: i32, factor: f64, out: &mut Vec<InputEvent>) {
        if factor == 1.0 {
            out.push(InputEvent::new(EventType::RELATIVE.0, if is_fine { codes.0 } else { codes.1 }.0, value));
            return;
        }
        // The notches of a fine wheel are counted anew.
        if self.fine != is_fine {
            return;
        }
        let turned = if is_fine { value } else { value * WHEEL_UNIT };
        // libinput takes less than half a notch for a tremble where a wheel clicks.
        let least = if turned.abs() >= WHEEL_UNIT { WHEEL_UNIT as f64 / 2.0 } else { 1.0 };
        let turned = self.rest.of(turned, factor, least);
        if turned == 0 {
            return;
        }
        if is_fine {
            out.push(InputEvent::new(EventType::RELATIVE.0, codes.0.0, turned));
        }
        if self.notch.signum() == -turned.signum() {
            self.notch = 0;
        }
        self.notch += turned;
        let notches = self.notch / WHEEL_UNIT;
        if notches != 0 {
            self.notch -= notches * WHEEL_UNIT;
            out.push(InputEvent::new(EventType::RELATIVE.0, codes.1.0, notches));
        }
    }
}

/// Decides what becomes of everything that a node says.
#[derive(Debug, Default)]
struct Passer {
    plan: Plan,
    /// The mouse is taken over: what isn't passed on is lost to the desktop.
    taken: bool,
    /// Buttons that are down and that the desktop doesn't see, and whether the pointer rests.
    kept: BTreeMap<u16, bool>,
    /// Those that it does see.
    passed: BTreeSet<u16>,
    /// The last one that was let go without it.
    last: Option<u16>,
    x: Part,
    y: Part,
    wheel: Wheel,
    tilt: Wheel,
    moved: (i32, i32),
    /// Something was lost: nothing counts until the next frame begins.
    lost: bool,
}

impl Passer {
    fn new(fine_wheel: bool, fine_tilt: bool) -> Passer {
        let wheel = |fine| Wheel { fine, ..Default::default() };
        Passer { wheel: wheel(fine_wheel), tilt: wheel(fine_tilt), ..Default::default() }
    }

    fn is_held(&self) -> bool {
        !self.kept.is_empty() || !self.passed.is_empty()
    }

    fn button(&mut self, code: u16, pressed: bool, out: &mut Vec<InputEvent>, tell: &mut impl FnMut(Heard)) {
        let taken = if pressed {
            match self.plan.buttons.get(&code).filter(|_| self.taken) {
                Some(rests) => self.kept.insert(code, *rests).is_none(),
                None => !self.passed.insert(code),
            }
        } else {
            // What was kept when it was pressed is kept until it is let go, whatever has changed since.
            let kept = self.kept.remove(&code).is_some();
            if kept {
                self.last = Some(code);
            } else {
                self.passed.remove(&code);
            }
            kept
        };
        if !taken {
            out.push(InputEvent::new(EventType::KEY.0, code, pressed as i32));
        }
        tell(Heard::Button { code, pressed, taken });
    }

    /// Adds what the desktop is to hear of it to `out`. True at the end of a frame.
    fn hear(&mut self, ev: &InputEvent, out: &mut Vec<InputEvent>, tell: &mut impl FnMut(Heard)) -> bool {
        const FINE: (Rel, Rel) = (Rel::REL_WHEEL_HI_RES, Rel::REL_WHEEL);
        const FINE_TILT: (Rel, Rel) = (Rel::REL_HWHEEL_HI_RES, Rel::REL_HWHEEL);
        let (kind, code, value) = (ev.event_type(), ev.code(), ev.value());
        if kind == EventType::SYNCHRONIZATION {
            if code == SynchronizationCode::SYN_DROPPED.0 {
                self.lost = true;
                self.moved = (0, 0);
                out.clear();
                return false;
            }
            if self.moved != (0, 0) {
                let (dx, dy) = std::mem::take(&mut self.moved);
                tell(Heard::Motion { dx, dy });
            }
            return code == SynchronizationCode::SYN_REPORT.0;
        }
        if self.lost {
            return false;
        }
        match kind {
            EventType::KEY if is_button(code) => {
                if value != 2 {
                    self.button(code, value == 1, out, tell);
                }
            }
            EventType::RELATIVE => match Rel(code) {
                Rel::REL_X | Rel::REL_Y => {
                    let is_x = code == Rel::REL_X.0;
                    if self.kept.values().any(|rests| *rests) {
                        *(if is_x { &mut self.moved.0 } else { &mut self.moved.1 }) += value;
                        return false;
                    }
                    let part = if is_x { &mut self.x } else { &mut self.y };
                    let value = part.of(value, self.plan.pointer, 1.0);
                    if value != 0 {
                        out.push(InputEvent::new(kind.0, code, value));
                    }
                }
                Rel::REL_WHEEL_HI_RES => self.wheel.turn(FINE, true, value, self.plan.wheel, out),
                Rel::REL_WHEEL => self.wheel.turn(FINE, false, value, self.plan.wheel, out),
                Rel::REL_HWHEEL_HI_RES => self.tilt.turn(FINE_TILT, true, value, self.plan.tilt, out),
                Rel::REL_HWHEEL => self.tilt.turn(FINE_TILT, false, value, self.plan.tilt, out),
                _ => out.push(*ev),
            },
            EventType::KEY => out.push(*ev),
            _ => {}
        }
        false
    }

    /// Something was lost. `down`: the buttons that are down now.
    fn catch_up(&mut self, down: &BTreeSet<u16>, out: &mut Vec<InputEvent>, tell: &mut impl FnMut(Heard)) {
        self.lost = false;
        let before: BTreeSet<u16> = self.kept.keys().copied().chain(self.passed.iter().copied()).collect();
        for code in before.difference(down) {
            self.button(*code, false, out, tell);
        }
        for code in down.difference(&before) {
            self.button(*code, true, out, tell);
        }
    }

    /// Lets go of everything that is down on the copy.
    fn let_go(&mut self, out: &mut Vec<InputEvent>) {
        self.kept.clear();
        out.extend(std::mem::take(&mut self.passed).iter().map(|code| InputEvent::new(EventType::KEY.0, *code, 0)));
    }
}

// ---------------------------------------------------------------- the thread

enum Order {
    Plan(Plan),
    /// The button does what it does by itself after all.
    Click(u16),
    /// Everything is let go and given back, and said so.
    Leave(mpsc::Sender<()>),
}

struct Copy {
    dev: OwnedFd,
    /// By then the desktop has surely found it: before that the pointer would stand still.
    found: Instant,
    /// It isn't needed any more, and goes then if it isn't needed again.
    goes: Option<Instant>,
}

struct Listener {
    dev: RawDevice,
    label: String,
    tell: Mailbox,
    passer: Passer,
    copy: Option<Copy>,
    /// Something didn't work, and isn't tried again before that.
    not_before: Instant,
    trouble: Option<String>,
    out: Vec<InputEvent>,
}

impl Listener {
    fn tell(mailbox: &Mailbox, heard: Heard) {
        let _ = mailbox.send(DeviceMsg::Heard(heard));
    }

    fn run(mut self, orders: mpsc::Receiver<Order>, wake: OwnedFd) {
        let fd = self.dev.as_raw_fd();
        listen_to(fd, &[EventType::KEY]);
        self.passer.passed = down(&self.dev);
        let mut events = [InputEvent::new(0, 0, 0); 64];
        loop {
            let due = self.settle();
            let mut polled = [fd, wake.as_raw_fd()].map(|fd| libc::pollfd { fd, events: libc::POLLIN, revents: 0 });
            // Rounded up, or it would wake up a moment too early, again and again.
            let wait =
                due.map_or(-1, |t| t.saturating_duration_since(Instant::now()).as_micros().div_ceil(1000) as i32);
            unsafe { libc::poll(polled.as_mut_ptr(), 2, wait) };
            if polled[0].revents != 0 {
                match read(fd, &mut events) {
                    Ok(n) => self.hear(&events[..n]),
                    Err(e) if matches!(e.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::Interrupted) => {}
                    Err(e) => {
                        debug!("{}: {e}", self.label);
                        self.let_go();
                        return Self::tell(&self.tell, Heard::Gone);
                    }
                }
            }
            if polled[1].revents != 0 {
                let mut count = 0;
                unsafe { libc::eventfd_read(wake.as_raw_fd(), &mut count) };
                loop {
                    match orders.try_recv() {
                        Ok(Order::Plan(plan)) => self.passer.plan = plan,
                        Ok(Order::Click(code)) if self.passer.taken && self.passer.last == Some(code) => {
                            for value in [1, 0] {
                                self.out.push(InputEvent::new(EventType::KEY.0, code, value));
                                self.pass_on();
                            }
                        }
                        Ok(Order::Click(_)) => {}
                        Ok(Order::Leave(done)) => {
                            self.let_go();
                            let _ = done.send(());
                            return;
                        }
                        Err(mpsc::TryRecvError::Empty) => break,
                        Err(mpsc::TryRecvError::Disconnected) => return self.let_go(),
                    }
                }
            }
        }
    }

    fn hear(&mut self, events: &[InputEvent]) {
        let tell = &mut |heard| Self::tell(&self.tell, heard);
        let mut frames = Vec::new();
        for ev in events {
            if self.passer.hear(ev, &mut self.out, tell) {
                if self.passer.lost {
                    self.passer.catch_up(&down(&self.dev), &mut self.out, tell);
                }
                frames.append(&mut self.out);
                if frames.last().is_some_and(|last| last.event_type() != EventType::SYNCHRONIZATION) {
                    frames.push(InputEvent::new(EventType::SYNCHRONIZATION.0, SynchronizationCode::SYN_REPORT.0, 0));
                }
            }
        }
        if let Some(copy) = self.copy.as_ref().filter(|_| self.passer.taken && !frames.is_empty()) {
            write(copy.dev.as_raw_fd(), &frames);
        }
    }

    /// Ends the frame, and the copy says it.
    fn pass_on(&mut self) {
        self.out.push(InputEvent::new(EventType::SYNCHRONIZATION.0, SynchronizationCode::SYN_REPORT.0, 0));
        if let Some(copy) = self.copy.as_ref().filter(|_| self.passer.taken) {
            write(copy.dev.as_raw_fd(), &self.out);
        }
        self.out.clear();
    }

    fn trouble(&mut self, trouble: Option<String>) {
        if self.trouble != trouble {
            if let Some(trouble) = &trouble {
                warn!("{}: {trouble}", self.label);
            }
            self.trouble = trouble.clone();
            Self::tell(&self.tell, Heard::Trouble(trouble));
        }
    }

    /// Takes the mouse over or gives it back, whatever is wanted, but never while a button is down. Says when there is
    /// something to do again.
    fn settle(&mut self) -> Option<Instant> {
        let (take, now) = (self.passer.plan.take, Instant::now());
        // When it is let go that wakes us up.
        if take != self.passer.taken && self.passer.is_held() {
            return None;
        }
        if !take {
            self.give_back();
            let goes = *self.copy.as_mut()?.goes.get_or_insert(now + KEPT);
            if now >= goes {
                self.copy = None;
                return None;
            }
            return Some(goes);
        }
        if let Some(copy) = &mut self.copy {
            copy.goes = None;
        }
        if self.passer.taken {
            return None;
        }
        let ready = self.copy.as_ref().map_or(self.not_before, |copy| copy.found.max(self.not_before));
        if now < ready {
            return Some(ready);
        }
        if self.copy.is_none() {
            match copy_of(&self.dev) {
                Ok(dev) => {
                    self.copy = Some(Copy { dev, found: now + FOUND, goes: None });
                    return Some(now + FOUND);
                }
                Err(e) => return Some(self.try_again("Mouse Master may not press keys and buttons yet.", e)),
            }
        }
        if let Err(e) = self.dev.grab() {
            return Some(self.try_again("Another program has taken this mouse over.", e));
        }
        // Pressed at the very last moment: the desktop has seen that, so it has to see how it ends.
        self.passer.passed = down(&self.dev);
        if self.passer.is_held() {
            let _ = self.dev.ungrab();
            return None;
        }
        info!("{} is taken over", self.label);
        self.passer.taken = true;
        self.trouble(None);
        listen_to(self.dev.as_raw_fd(), &[EventType::KEY, EventType::RELATIVE]);
        None
    }

    fn try_again(&mut self, trouble: &str, e: io::Error) -> Instant {
        debug!("{}: {e}", self.label);
        self.trouble(Some(trouble.into()));
        self.not_before = Instant::now() + AGAIN;
        self.not_before
    }

    fn give_back(&mut self) {
        if self.passer.taken {
            listen_to(self.dev.as_raw_fd(), &[EventType::KEY]);
            let _ = self.dev.ungrab();
            self.passer.taken = false;
            info!("{} is given back", self.label);
        }
        self.trouble(None);
    }

    fn let_go(&mut self) {
        self.passer.let_go(&mut self.out);
        self.pass_on();
        self.give_back();
    }
}

/// One node that is listened to, until this is dropped.
enum Ear {
    Node { orders: mpsc::Sender<Order>, wake: OwnedFd },
    Puppet(Puppet),
}

impl Ear {
    fn open(node: &MouseNode, tell: Mailbox) -> io::Result<Ear> {
        if let Some(puppet) = &node.puppet {
            puppet.0.lock().tell = Some(tell);
            return Ok(Ear::Puppet(puppet.clone()));
        }
        let dev = RawDevice::open(&node.path)?;
        let fd = dev.as_raw_fd();
        let wake = unsafe {
            let flags = libc::fcntl(fd, libc::F_GETFL);
            libc::fcntl(fd, libc::F_SETFL, flags | libc::O_NONBLOCK);
            let wake = libc::eventfd(0, libc::EFD_CLOEXEC | libc::EFD_NONBLOCK);
            if wake < 0 {
                return Err(io::Error::last_os_error());
            }
            OwnedFd::from_raw_fd(wake)
        };
        let has = |axis| dev.supported_relative_axes().is_some_and(|axes| axes.contains(axis));
        let listener = Listener {
            passer: Passer::new(has(Rel::REL_WHEEL_HI_RES), has(Rel::REL_HWHEEL_HI_RES)),
            dev,
            label: format!("{} ({})", node.facts.name, node.path.display()),
            tell,
            copy: None,
            not_before: Instant::now(),
            trouble: None,
            out: Vec::new(),
        };
        let (orders, rx) = mpsc::channel();
        let theirs = wake.try_clone()?;
        std::thread::Builder::new().name("mouse".into()).spawn(move || listener.run(rx, theirs))?;
        Ok(Ear::Node { orders, wake })
    }

    fn order(&self, order: Order) {
        match self {
            Ear::Node { orders, wake } => {
                if orders.send(order).is_ok() {
                    unsafe { libc::eventfd_write(wake.as_raw_fd(), 1) };
                }
            }
            Ear::Puppet(puppet) => puppet.order(order),
        }
    }
}

impl Drop for Ear {
    fn drop(&mut self) {
        let (tx, done) = mpsc::channel();
        self.order(Order::Leave(tx));
        // It takes a moment at most, and whoever closes an ear counts on it.
        let _ = done.recv_timeout(Duration::from_millis(500));
    }
}

/// All nodes of one mouse.
pub struct Ears {
    tell: Mailbox,
    open: BTreeMap<PathBuf, Ear>,
    nodes: Vec<MouseNode>,
    plan: Plan,
}

impl Ears {
    pub fn new(tell: Mailbox) -> Ears {
        Ears { tell, open: BTreeMap::new(), nodes: Vec::new(), plan: Plan::default() }
    }

    /// Listens to these, and to no others.
    pub fn listen(&mut self, nodes: Vec<MouseNode>) {
        self.open.retain(|path, _| nodes.iter().any(|n| n.path == *path));
        for node in &nodes {
            if !self.open.contains_key(&node.path) {
                match Ear::open(node, self.tell.clone()) {
                    Ok(ear) => {
                        ear.order(Order::Plan(self.plan.clone()));
                        self.open.insert(node.path.clone(), ear);
                    }
                    Err(e) => debug!("cannot listen to {}: {e}", node.path.display()),
                }
            }
        }
        self.nodes = nodes;
    }

    /// Lets go of everything and hears nothing more. The nodes are still known.
    pub fn close(&mut self) {
        self.open.clear();
    }

    pub fn plan(&mut self, plan: Plan) {
        if plan != self.plan {
            self.open.values().for_each(|ear| ear.order(Order::Plan(plan.clone())));
            self.plan = plan;
        }
    }

    /// The button that was let go last does what it does by itself.
    pub fn click(&self, code: u16) {
        self.open.values().for_each(|ear| ear.order(Order::Click(code)));
    }

    pub fn nodes(&self) -> &[MouseNode] {
        &self.nodes
    }

    pub fn has(&self, code: u16) -> bool {
        self.nodes.iter().any(|n| n.buttons.contains(&code))
    }

    pub fn has_wheel(&self) -> bool {
        self.nodes.iter().any(|n| n.wheel)
    }
}

/// Stands for a node where there is none: in tests, and for the demo.
#[derive(Clone, Default)]
pub struct Puppet(Arc<Mutex<Strings>>);

#[derive(Default)]
struct Strings {
    passer: Passer,
    tell: Option<Mailbox>,
    out: Vec<InputEvent>,
}

impl Puppet {
    fn order(&self, order: Order) {
        let strings = &mut *self.0.lock();
        match order {
            Order::Plan(plan) => strings.passer.plan = plan,
            Order::Click(code) => {
                strings.out.extend([1, 0].map(|value| InputEvent::new(EventType::KEY.0, code, value)));
            }
            Order::Leave(done) => {
                strings.passer.let_go(&mut strings.out);
                strings.tell = None;
                let _ = done.send(());
            }
        }
        strings.passer.taken = strings.passer.plan.take && strings.tell.is_some();
    }

    /// The hand does something: a kind, a code and a value each.
    pub fn does(&self, events: &[(EventType, u16, i32)]) {
        let strings = &mut *self.0.lock();
        let tell = &mut |heard| {
            if let Some(mailbox) = &strings.tell {
                Listener::tell(mailbox, heard);
            }
        };
        let end = (EventType::SYNCHRONIZATION, SynchronizationCode::SYN_REPORT.0, 0);
        for (kind, code, value) in events.iter().chain([&end]) {
            strings.passer.hear(&InputEvent::new(kind.0, *code, *value), &mut strings.out, tell);
        }
    }

    pub fn button(&self, code: KeyCode, pressed: bool) {
        self.does(&[(EventType::KEY, code.0, pressed as i32)]);
    }

    pub fn moves(&self, dx: i32, dy: i32) {
        self.does(&[(EventType::RELATIVE, Rel::REL_X.0, dx), (EventType::RELATIVE, Rel::REL_Y.0, dy)]);
    }

    /// What the desktop has seen of it since the last time.
    #[cfg(test)]
    pub fn seen(&self) -> Vec<(EventType, u16, i32)> {
        let out = std::mem::take(&mut self.0.lock().out);
        out.iter().map(|ev| (ev.event_type(), ev.code(), ev.value())).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: EventType = EventType::KEY;
    const REL: EventType = EventType::RELATIVE;
    const SYN: EventType = EventType::SYNCHRONIZATION;
    const RIGHT: u16 = KeyCode::BTN_RIGHT.0;
    const LEFT: u16 = KeyCode::BTN_LEFT.0;

    fn passer(plan: Plan) -> Passer {
        let mut passer = Passer::new(true, true);
        passer.taken = plan.take;
        passer.plan = plan;
        passer
    }

    /// What is passed on, and what is told.
    fn hear(p: &mut Passer, events: &[(EventType, u16, i32)]) -> (Vec<(u16, i32)>, Vec<String>) {
        let (mut out, mut told) = (Vec::new(), Vec::new());
        for (kind, code, value) in events {
            p.hear(&InputEvent::new(kind.0, *code, *value), &mut out, &mut |h| told.push(format!("{h:?}")));
        }
        p.hear(&InputEvent::new(SYN.0, 0, 0), &mut out, &mut |h| told.push(format!("{h:?}")));
        (out.iter().map(|e| (e.code(), e.value())).collect(), told)
    }

    fn rests(code: u16) -> Plan {
        Plan { take: true, buttons: [(code, true)].into(), ..Default::default() }
    }

    #[test]
    fn everything_else_is_passed_on_as_it_is() {
        let mut p = passer(rests(RIGHT));
        let frame =
            [(REL, Rel::REL_X.0, 3), (REL, Rel::REL_Y.0, -2), (KEY, LEFT, 1), (REL, Rel::REL_WHEEL_HI_RES.0, 15)];
        let (out, told) = hear(&mut p, &frame);
        assert_eq!(out, frame.map(|e| (e.1, e.2)));
        assert_eq!(told, ["Button { code: 272, pressed: true, taken: false }"]);
        assert!(p.is_held());
        assert_eq!(hear(&mut p, &[(KEY, LEFT, 0)]).0, [(LEFT, 0)]);
        assert!(!p.is_held());
    }

    #[test]
    fn a_kept_button_rests_the_pointer() {
        let mut p = passer(rests(RIGHT));
        assert_eq!(hear(&mut p, &[(KEY, RIGHT, 1)]).0, []);
        let (out, told) = hear(&mut p, &[(REL, Rel::REL_X.0, 3), (REL, Rel::REL_Y.0, -2), (REL, Rel::REL_WHEEL.0, 1)]);
        assert_eq!((out, told), (vec![(Rel::REL_WHEEL.0, 1)], vec!["Motion { dx: 3, dy: -2 }".to_string()]));
        // Another app comes to the front where it does nothing of that kind: its release still belongs to the press.
        p.plan = Plan { take: true, ..Default::default() };
        let (out, told) = hear(&mut p, &[(KEY, RIGHT, 0)]);
        assert_eq!((out.len(), told), (0, vec!["Button { code: 273, pressed: false, taken: true }".to_string()]));
        assert_eq!(hear(&mut p, &[(KEY, RIGHT, 1), (REL, Rel::REL_X.0, 3)]).0, [(RIGHT, 1), (Rel::REL_X.0, 3)]);
    }

    #[test]
    fn a_slower_pointer_loses_nothing() {
        let mut p = passer(Plan { take: true, pointer: 0.3, ..Default::default() });
        let moved: i32 = (0..100).flat_map(|_| hear(&mut p, &[(REL, Rel::REL_X.0, 1)]).0).map(|e| e.1).sum();
        assert_eq!(moved, 30);
        let back: i32 = (0..100).flat_map(|_| hear(&mut p, &[(REL, Rel::REL_X.0, -1)]).0).map(|e| e.1).sum();
        assert_eq!(moved + back, 0);
    }

    #[test]
    fn wheels() {
        let fine = |v| (REL, Rel::REL_WHEEL_HI_RES.0, v);
        let notch = |v| (REL, Rel::REL_WHEEL.0, v);
        // Twice as far, the other way round: the notches fit to it.
        let mut p = passer(Plan { take: true, wheel: -2.0, ..Default::default() });
        assert_eq!(hear(&mut p, &[fine(120), notch(1)]).0, [(Rel::REL_WHEEL_HI_RES.0, -240), (Rel::REL_WHEEL.0, -2)]);
        // Where it clicks, a third of the way comes in pieces that the desktop doesn't take for a tremble.
        let mut p = passer(Plan { take: true, wheel: 0.3, ..Default::default() });
        let out: Vec<_> = (0..10).flat_map(|_| hear(&mut p, &[fine(120), notch(1)]).0).collect();
        let sum = |code: u16| out.iter().filter(|e| e.0 == code).map(|e| e.1).sum::<i32>();
        assert_eq!((sum(Rel::REL_WHEEL_HI_RES.0), sum(Rel::REL_WHEEL.0)), (360, 3));
        assert!(out.iter().all(|e| e.0 != Rel::REL_WHEEL_HI_RES.0 || e.1 >= 60));
        // One that only knows notches.
        let mut p = Passer::new(false, false);
        (p.plan, p.taken) = (Plan { wheel: 1.5, ..Default::default() }, true);
        let out: Vec<_> = (0..4).flat_map(|_| hear(&mut p, &[notch(1)]).0).collect();
        assert_eq!(out, [1, 2, 1, 2].map(|n| (Rel::REL_WHEEL.0, n)));
        // To the side it is as it came.
        assert_eq!(hear(&mut p, &[(REL, Rel::REL_HWHEEL.0, 1)]).0, [(Rel::REL_HWHEEL.0, 1)]);
    }

    #[test]
    fn what_was_lost_is_made_up_for() {
        let mut p = passer(rests(RIGHT));
        hear(&mut p, &[(KEY, RIGHT, 1), (KEY, LEFT, 1)]);
        let (mut out, mut told) = (Vec::new(), Vec::new());
        let ev = |kind: EventType, code, value| InputEvent::new(kind.0, code, value);
        p.hear(&ev(REL, 0, 5), &mut out, &mut |_| {});
        p.hear(&ev(SYN, SynchronizationCode::SYN_DROPPED.0, 0), &mut out, &mut |_| {});
        p.hear(&ev(KEY, KeyCode::BTN_SIDE.0, 1), &mut out, &mut |_| {});
        assert!(p.hear(&ev(SYN, 0, 0), &mut out, &mut |_| {}) && p.lost && out.is_empty());
        p.catch_up(&[KeyCode::BTN_MIDDLE.0].into(), &mut out, &mut |h| told.push(format!("{h:?}")));
        assert_eq!(out.iter().map(|e| (e.code(), e.value())).collect::<Vec<_>>(), [(LEFT, 0), (274, 1)]);
        assert_eq!(told[1], "Button { code: 273, pressed: false, taken: true }");
        assert!(!p.lost && p.kept.is_empty());
        out.clear();
        p.let_go(&mut out);
        assert_eq!((out.len(), out[0].code(), p.is_held()), (1, 274, false));
    }

    #[test]
    fn names_of_buttons() {
        let names: Vec<String> = (FIRST..FIRST + 8).map(key).collect();
        assert_eq!(names, ["left", "right", "middle", "back", "forward", "button-6", "button-7", "button-8"]);
        assert!((FIRST..FIRST + 16).all(|c| is_button(c) && code(&key(c)) == Some(c)));
        assert!([code("button-5"), code("button-17"), code("gesture"), code("cid-01a0")].iter().all(|c| c.is_none()));
        let shown = [RIGHT, FIRST + 5].map(control).map(|c| (c.key, c.name, c.role));
        assert_eq!(shown[0], ("right".into(), "Right button".into(), Some("right".into())));
        assert_eq!(shown[1], ("button-6".into(), "Button 6".into(), None));
    }

    #[test]
    fn it_is_only_taken_over_if_it_has_to_be() {
        let own =
            Own { buttons: [RIGHT, KeyCode::BTN_SIDE.0].into(), scroll_speed: true, tilt: true, ..Default::default() };
        let general = General::default();
        let plan = |config: &str, general: &General| {
            let config: DeviceConfig = serde_json::from_str(config).unwrap();
            Plan::new(&own, &config.bindings, &config, general)
        };
        for native in [
            r#"{"bindings":{"buttons":{}}}"#,
            r#"{"bindings":{"buttons":{"right":{"type":"default"},"back":{"type":"builtin","id":"back"}}}}"#,
            r#"{"bindings":{"buttons":{"middle":{"type":"none"},"gesture":{"type":"none"}}}}"#,
            // The mouse does that itself.
            r#"{"settings":{"pointerSpeed":0.5,"invertScroll":true,"scrollSpeed":1}}"#,
        ] {
            assert_eq!(plan(native, &general), Plan::default(), "{native}");
        }
        let only_in_an_app = r#"{"profiles":[{"apps":["a"],"bindings":{"buttons":{"right":{"type":"gestures"}}}}]}"#;
        let there = plan(only_in_an_app, &general);
        assert!(there.take && there.buttons.is_empty());
        assert!(!plan(only_in_an_app, &General { app_profiles: false, ..general.clone() }).take);
        let bound = r#"{"bindings":{"buttons":{"right":{"type":"gestures"},"back":{"type":"none"}}}}"#;
        assert_eq!(plan(bound, &general).buttons, [(RIGHT, true), (KeyCode::BTN_SIDE.0, false)].into());
        assert_eq!(plan(bound, &General { paused: true, ..general.clone() }), Plan::default());
        let faster = plan(r#"{"settings":{"scrollSpeed":2}}"#, &general);
        assert_eq!(faster, Plan { take: true, wheel: 2.0, tilt: 2.0, ..Default::default() });
    }
}
