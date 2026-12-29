//! A mouse that speaks no language of its own: what the hand does with it is heard through its event nodes, and all
//! that is set for it happens there too.

use std::collections::BTreeSet;
use std::sync::Arc;
use std::time::Duration;

use evdev::KeyCode;
use tokio::sync::mpsc;
use tracing::{debug, info};

use super::ear::{self, Ears, Heard, Own, Plan};
use super::hand::{self, Hand};
use super::mice::MouseNode;
use super::power;
use super::snapshot::{Capabilities, Connection, Control, DeviceSnapshot};
use super::{DaemonEvent, DeviceMsg, Mailbox, Shared};
use crate::actions::catalog::DeviceOp;
use crate::actions::exec::DeviceRequest;
use crate::config::Bindings;

/// How often it is asked for its battery.
const LOOK: Duration = Duration::from_secs(5 * 60);
/// What a mouse most likely has if nobody knows: counts to an inch.
const USUAL_DPI: u16 = 1000;

/// `doubtful`: there may be no mouse, so it is only shown once it has said something.
pub fn spawn(shared: Arc<Shared>, id: String, nodes: Vec<MouseNode>, doubtful: bool) -> Mailbox {
    let (tx, rx) = mpsc::unbounded_channel();
    // One that was here before keeps the buttons that were found then.
    let known = shared.registry.snapshot(&id).map(|old| (*old).clone());
    let hidden = doubtful && known.is_none() && !shared.config.has_device(&id);
    let mut hand = Hand::new(shared.clone(), tx.clone());
    hand.device = id.clone();
    let mouse = PlainMouse {
        shared,
        mailbox: tx.clone(),
        ears: Ears::new(tx.clone()),
        hand,
        snap: DeviceSnapshot { id, controls: known.map(|k| k.controls).unwrap_or_default(), ..Default::default() },
        bindings: Bindings::default(),
        hidden,
        battery_warned: false,
    };
    tokio::spawn(mouse.run(nodes, rx));
    tx
}

struct PlainMouse {
    shared: Arc<Shared>,
    mailbox: Mailbox,
    ears: Ears,
    hand: Hand,
    snap: DeviceSnapshot,
    bindings: Bindings,
    hidden: bool,
    battery_warned: bool,
}

impl PlainMouse {
    async fn run(mut self, nodes: Vec<MouseNode>, mut rx: mpsc::UnboundedReceiver<DeviceMsg>) {
        let mut app = self.shared.active_app.clone();
        let mut present = self.shared.present.clone();
        let mut look = tokio::time::interval(LOOK);
        self.listen(nodes);
        if !self.hidden {
            self.appear();
        }
        loop {
            tokio::select! {
                msg = rx.recv() => match msg {
                    None | Some(DeviceMsg::Shutdown) => break,
                    Some(DeviceMsg::Stop(ack)) => {
                        self.let_go();
                        let _ = ack.send(());
                        break;
                    }
                    Some(DeviceMsg::Nodes(nodes)) => self.listen(nodes),
                    Some(DeviceMsg::Heard(heard)) => self.heard(heard).await,
                    Some(DeviceMsg::Configure) => self.configure(),
                    Some(DeviceMsg::Do(request)) => self.request(request),
                    Some(DeviceMsg::Command(_, reply)) => {
                        let _ = reply.send(Err("This mouse can’t do that.".into()));
                    }
                    Some(DeviceMsg::Monitor(true)) => self.look_at_battery(),
                    Some(DeviceMsg::Battery(battery)) => {
                        self.snap.battery = battery;
                        self.snap.capabilities.battery = battery.is_some();
                        self.publish();
                        self.shared.watch_battery(Some(&self.snap), &mut self.battery_warned);
                    }
                    Some(_) => {}
                },
                changed = app.changed() => if changed.is_ok() {
                    self.configure();
                },
                changed = present.changed() => if changed.is_ok() {
                    // Another user has the seat, and nobody listens to what they do.
                    if !*present.borrow_and_update() {
                        self.let_go();
                    }
                },
                _ = look.tick() => self.look_at_battery(),
            }
        }
        self.let_go();
        if !self.hidden {
            self.shared.registry.detach(&self.snap.id, &self.mailbox);
            self.shared.emit(DaemonEvent::Changed);
        }
        info!("{} has gone", self.snap.name);
    }

    fn let_go(&mut self) {
        self.hand.let_go();
        self.ears.close();
    }

    /// These are its nodes now, and they may be opened.
    fn listen(&mut self, nodes: Vec<MouseNode>) {
        self.ears.listen(nodes);
        let Some(facts) = self.ears.nodes().first().map(|n| n.facts.clone()) else { return };
        let named = [KeyCode::BTN_RIGHT, KeyCode::BTN_MIDDLE, KeyCode::BTN_SIDE, KeyCode::BTN_EXTRA].map(|b| b.0);
        let mut controls: Vec<Control> = named.into_iter().filter(|c| self.ears.has(*c)).map(ear::control).collect();
        controls.extend(self.snap.controls.drain(..).filter(|c| c.role.is_none()));
        let wheel = self.ears.has_wheel();
        self.snap = DeviceSnapshot {
            id: std::mem::take(&mut self.snap.id),
            name: facts.name,
            maker: facts.maker,
            kind: "mouse".into(),
            plain: true,
            online: true,
            connection: Connection { transport: facts.transport, receiver_name: None },
            capabilities: Capabilities {
                pointer_speed: true,
                scroll_speed: wheel,
                invert_scroll: wheel,
                gestures: true,
                battery: self.snap.battery.is_some(),
                ..Default::default()
            },
            controls,
            battery: self.snap.battery,
            active_profile: self.snap.active_profile.take(),
            error: self.snap.error.take(),
            ..Default::default()
        };
        self.configure();
    }

    /// There is a mouse.
    fn appear(&mut self) {
        self.hidden = false;
        let name = self.snap.name.clone();
        self.shared.config.update_device(&self.snap.id, |c| c.name = name);
        self.publish();
    }

    fn publish(&self) {
        if !self.hidden && self.shared.registry.snapshot(&self.snap.id).is_none_or(|old| *old != self.snap) {
            self.shared.registry.publish(self.snap.clone(), &self.mailbox);
            self.shared.emit(DaemonEvent::Changed);
        }
    }

    fn configure(&mut self) {
        let (config, general) = (self.shared.config.device(&self.snap.id), self.shared.config.general());
        let (profile, bindings) = hand::in_effect(&config, &general, &self.shared.active_app.borrow());
        self.snap.active_profile = profile.map(|p| p.id.clone());
        // Every button that something is set for, and not only those that are known: it may come from another computer.
        let buttons: BTreeSet<u16> =
            config.all_bindings().flat_map(|b| b.buttons.keys()).filter_map(|k| ear::code(k)).collect();
        let own = Own {
            buttons: buttons.into_iter().filter(|c| *c != KeyCode::BTN_LEFT.0).collect(),
            pointer_speed: true,
            scroll_speed: true,
            invert_scroll: true,
            tilt: true,
        };
        self.ears.plan(Plan::new(&own, &bindings, &config, &general));
        self.bindings = bindings;
        self.publish();
    }

    async fn heard(&mut self, heard: Heard) {
        match heard {
            Heard::Button { code, pressed, taken } => {
                self.notice(code);
                self.hand.button(&self.ears, &self.bindings, code, pressed, taken).await;
            }
            Heard::Motion { dx, dy } => {
                let dpi = self.ears.nodes().iter().find_map(|n| n.facts.dpi).unwrap_or(USUAL_DPI);
                self.hand.motion(dx, dy, dpi).await;
            }
            Heard::Trouble(trouble) => {
                self.snap.error = trouble;
                self.publish();
            }
            Heard::Gone => self.hand.let_go(),
        }
    }

    /// Many say that they have more buttons than there are, so one without a name is only there once it was pressed.
    fn notice(&mut self, code: u16) {
        if code >= KeyCode::BTN_FORWARD.0 && !self.snap.controls.iter().any(|c| ear::code(&c.key) == Some(code)) {
            debug!("{}: found {}", self.snap.name, ear::key(code));
            self.snap.controls.push(ear::control(code));
            self.snap.controls.sort_by_key(|c| ear::code(&c.key));
            self.publish();
        }
        if self.hidden {
            self.appear();
        }
    }

    fn request(&mut self, request: DeviceRequest) {
        match request {
            DeviceRequest::Op(DeviceOp::ShowBattery) => self.shared.show_battery(&self.snap),
            DeviceRequest::Op(DeviceOp::InvertScrollToggle) => {
                let settings = self.shared.config.update_device(&self.snap.id, |c| {
                    c.settings.invert_scroll = Some(c.settings.invert_scroll != Some(true));
                    c.settings.clone()
                });
                self.configure();
                self.shared.emit(DaemonEvent::Changed);
                let reversed = settings.invert_scroll == Some(true);
                self.shared.osd(if reversed { "Scrolling reversed" } else { "Scrolling as usual" });
            }
            other => debug!("{}: {other:?} is not there", self.snap.name),
        }
    }

    /// It can take seconds until a sleeping mouse has answered, so nothing waits for it.
    fn look_at_battery(&self) {
        let (mailbox, nodes, before) = (self.mailbox.clone(), self.ears.nodes().to_vec(), self.snap.battery);
        tokio::spawn(async move {
            let battery = power::read(&nodes).await;
            if battery != before {
                let _ = mailbox.send(DeviceMsg::Battery(battery));
            }
        });
    }
}
