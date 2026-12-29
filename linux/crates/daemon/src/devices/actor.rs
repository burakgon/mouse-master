//! One task per device: owns the HID++ device, applies the configuration,
//! turns events into actions and answers commands from clients.

use std::collections::{BTreeSet, HashMap};
use std::sync::Arc;
use std::time::{Duration, Instant};

use hidpp::controls::{self, Role};
use hidpp::features::{
    battery, change_host, device_info, dpi, haptic, hires_wheel, hosts_info, id as fid, onboard_profiles, report_rate,
    reprog_controls, smartshift, thumbwheel, wireless_status,
};
use hidpp::{Channel, Device, Params, Report};
use tokio::sync::mpsc;
use tracing::{debug, info, warn};

use super::ear::{self, Ears, Heard, Own, Plan};
use super::hand::{self, Hand};
use super::mice::{MouseNode, Spot};
use super::snapshot::*;
use super::{Command, DaemonEvent, DeviceMsg, Mailbox, Outcome, Shared};
use crate::actions::catalog::DeviceOp;
use crate::actions::exec::DeviceRequest;
use crate::actions::{Action, GestureMode, MouseButton};
use crate::config::{Bindings, DeviceSettings, ThumbwheelBinding, WheelModeSetting};
use crate::thumbwheel::{ThumbOutput, ThumbwheelTracker};
use crate::window::ActiveApp;

/// Controls that hid-logitech-hidpp diverts and maps to input events itself
/// (HIDPP_QUIRK_HIDPP_REPROG_CONTROLS_BTNS).
fn kernel_managed_controls(bus: hidpp::hidraw::Bus, product_id: u16) -> &'static [u16] {
    match (bus, product_id) {
        // Signature M650 over Bluetooth: back and forward.
        (hidpp::hidraw::Bus::Bluetooth, 0xB02A) => &[0x0053, 0x0056],
        _ => &[],
    }
}

pub fn spawn(shared: Arc<Shared>, channel: Channel, index: u8, connection: Connection) -> Mailbox {
    let (tx, rx) = mpsc::unbounded_channel();
    let actor = Actor::new(shared, channel, index, connection, tx.clone());
    tokio::spawn(actor.run(rx));
    tx
}

/// As long as it is there, the event nodes of the mouse belong to its actor.
struct Claimed {
    shared: Arc<Shared>,
    spot: Spot,
}

impl Drop for Claimed {
    fn drop(&mut self) {
        self.shared.claims.leave(&self.spot);
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
struct Diversion {
    divert: bool,
    raw_xy: bool,
}

struct Actor {
    shared: Arc<Shared>,
    channel: Channel,
    index: u8,
    mailbox: Mailbox,
    connection: Connection,
    claim: Claimed,
    dev: Option<Device>,
    snap: Option<DeviceSnapshot>,

    controls: Vec<reprog_controls::ControlInfo>,
    diverted: HashMap<u16, Diversion>,
    thumb_info: Option<thumbwheel::ThumbwheelInfo>,
    /// Thumb wheel reporting as last written: (diverted, inverted).
    thumb_applied: Option<(bool, bool)>,
    /// What was last written to the device, and what its buttons do now.
    settings: DeviceSettings,
    bindings: Bindings,
    bindings_dirty: bool,
    profile_dpi: Option<u16>,

    hand: Hand,
    /// What HID++ doesn't hand over is heard through the event nodes: the right button, and the speed of the wheel.
    ears: Ears,
    /// Diverted controls that are down.
    pressed: Vec<u16>,
    thumb: Option<ThumbwheelTracker>,
    /// The thumb wheel is shown as pressed in the app until then.
    thumb_lit_until: Option<Instant>,
    /// The resolution to go back to when the control for another one is let go.
    shift_saved_dpi: Option<u16>,
    skip_first_motion: bool,
    /// Controls with analytics key events turned on (live press highlighting).
    analytics: Vec<u16>,
    /// Another user has the seat: the device is left alone.
    away: bool,
    battery_warned: bool,
    app: ActiveApp,
}

impl Actor {
    fn new(shared: Arc<Shared>, channel: Channel, index: u8, connection: Connection, mailbox: Mailbox) -> Actor {
        let app = shared.active_app.borrow().clone();
        let spot = Spot::new(channel.info(), index);
        shared.claims.ask(spot.clone());
        Actor {
            hand: Hand::new(shared.clone(), mailbox.clone()),
            ears: Ears::new(mailbox.clone()),
            claim: Claimed { shared: shared.clone(), spot },
            shared,
            channel,
            index,
            mailbox,
            connection,
            dev: None,
            snap: None,
            controls: Vec::new(),
            diverted: HashMap::new(),
            thumb_info: None,
            thumb_applied: None,
            settings: DeviceSettings::default(),
            bindings: Bindings::default(),
            bindings_dirty: false,
            profile_dpi: None,
            pressed: Vec::new(),
            thumb: None,
            thumb_lit_until: None,
            shift_saved_dpi: None,
            skip_first_motion: false,
            analytics: Vec::new(),
            away: false,
            battery_warned: false,
            app,
        }
    }

    fn id(&self) -> String {
        self.hand.device.clone()
    }

    fn label(&self) -> String {
        match &self.snap {
            Some(snap) => snap.name.clone(),
            None => format!("device {:#04x} on {}", self.index, self.channel.info().devnode.display()),
        }
    }

    /// It is there, and ours to change.
    fn ready(&self) -> bool {
        !self.away && self.snap.as_ref().is_some_and(|s| s.online)
    }

    async fn run(mut self, mut rx: mpsc::UnboundedReceiver<DeviceMsg>) {
        // Initialize. A device that does not answer yet (it just reconnected, or
        // is asleep) is retried with a growing delay; a receiver also tells us
        // when one of its devices comes back.
        let mut online = true;
        let mut attempt: u32 = 0;
        loop {
            if online {
                match self.init().await {
                    Ok(()) => break,
                    Err(e) if e.is_offline() => {
                        debug!("{} is not answering: {e}", self.label());
                        online = false;
                        attempt += 1;
                        // Until it does, it is a mouse like any other. Those behind a receiver may be asleep.
                        if attempt == 4 && self.index == hidpp::DEVICE_INDEX_SELF {
                            self.shared.claims.leave(&self.claim.spot);
                        }
                    }
                    Err(e) => {
                        debug!("ignoring {}: {e}", self.label());
                        return;
                    }
                }
            }
            let retry = (attempt > 0 && attempt <= 8).then(|| Duration::from_millis(500 << (attempt - 1).min(6)));
            let msg = match retry {
                Some(delay) => tokio::select! {
                    msg = rx.recv() => Some(msg),
                    _ = tokio::time::sleep(delay) => None,
                },
                None => Some(rx.recv().await),
            };
            match msg {
                None => online = true,
                Some(Some(DeviceMsg::Online(true))) => {
                    online = true;
                    attempt = 0;
                }
                // The receiver says it is gone: wait for it instead of polling.
                Some(Some(DeviceMsg::Online(false))) => attempt = 0,
                Some(Some(DeviceMsg::Stop(ack))) => {
                    let _ = ack.send(());
                    return;
                }
                Some(Some(DeviceMsg::Shutdown)) | Some(None) => return,
                Some(Some(_)) => {}
            }
        }

        let mut app_rx = self.shared.active_app.clone();
        app_rx.mark_unchanged();
        let mut present_rx = self.shared.present.clone();
        present_rx.mark_unchanged();
        let mut battery_timer = tokio::time::interval(Duration::from_secs(15 * 60));
        battery_timer.tick().await;
        loop {
            let lit_until = self.thumb_lit_until;
            tokio::select! {
                msg = rx.recv() => match msg {
                    None | Some(DeviceMsg::Shutdown) => break,
                    Some(DeviceMsg::Stop(ack)) => {
                        self.let_go().await;
                        self.restore().await;
                        let _ = ack.send(());
                        break;
                    }
                    Some(DeviceMsg::Monitor(on)) => {
                        if self.ready() {
                            self.update_analytics(on).await;
                            // The thumb wheel reports through us while the app watches.
                            self.apply_thumbwheel().await;
                        }
                    }
                    Some(DeviceMsg::Resync) => {
                        self.resync().await;
                        self.publish();
                    }
                    Some(DeviceMsg::Report(report)) => self.on_report(report).await,
                    Some(DeviceMsg::Online(online)) => self.on_online(online).await,
                    Some(DeviceMsg::Configure) => self.configure().await,
                    Some(DeviceMsg::Nodes(nodes)) => self.listen(nodes),
                    Some(DeviceMsg::Heard(heard)) => self.on_heard(heard).await,
                    Some(DeviceMsg::Battery(_)) => {}
                    Some(DeviceMsg::Do(request)) => self.device_request(request).await,
                    Some(DeviceMsg::Command(cmd, reply)) => {
                        let _ = reply.send(self.on_command(cmd).await);
                    }
                },
                changed = app_rx.changed() => {
                    if changed.is_ok() {
                        self.app = app_rx.borrow_and_update().clone();
                        if self.ready() {
                            self.resolve_profile(false).await;
                        }
                    }
                }
                changed = present_rx.changed() => {
                    if changed.is_ok() {
                        let present = *present_rx.borrow_and_update();
                        self.on_presence(present).await;
                    }
                }
                _ = battery_timer.tick() => self.refresh_battery().await,
                _ = tokio::time::sleep_until(lit_until.unwrap_or_else(Instant::now).into()), if lit_until.is_some() => {
                    self.light_thumbwheel(false);
                }
            }
        }
        if let Some(snap) = &self.snap {
            self.shared.registry.detach(&snap.id, &self.mailbox);
            self.shared.emit(DaemonEvent::Changed);
            info!("{} disconnected", snap.name);
        }
    }

    // ---------------------------------------------------------------- init

    async fn init(&mut self) -> hidpp::Result<()> {
        let dev = Device::open(self.channel.clone(), self.index).await?;
        let name = device_info::name(&dev).await.unwrap_or_else(|_| self.channel.info().name.clone());
        let kind = device_info::kind(&dev).await.unwrap_or(device_info::DeviceKind::Unknown);
        let identity = if dev.has(fid::DEVICE_FW_VERSION) { device_info::identity(&dev).await.ok() } else { None };
        let serial = match &identity {
            Some(i) if i.serial_supported => device_info::serial_number(&dev).await.ok().filter(|s| !s.is_empty()),
            _ => None,
        };
        let node = self.channel.info();
        let model_pid = identity.as_ref().and_then(|i| i.model_ids.primary()).unwrap_or(node.product_id);
        let unit_id = identity.as_ref().map(|i| i.unit_id.clone()).unwrap_or_default();
        let id = if !unit_id.is_empty() && unit_id != "00000000" {
            format!("{model_pid:04x}-{unit_id}")
        } else if let Some(s) = &serial {
            format!("{model_pid:04x}-{s}")
        } else {
            format!("{model_pid:04x}-{}", node.uniq.replace(':', ""))
        };
        let mut firmware: Vec<Firmware> = identity
            .iter()
            .flat_map(|i| &i.firmware)
            .filter(|f| f.kind <= 2 && !f.name.is_empty())
            .map(|f| Firmware { kind: f.kind, name: f.name.clone(), version: f.version.clone() })
            .collect();
        // The one that people mean comes first.
        firmware.sort_by_key(|f| f.kind);

        self.skip_first_motion = dev.feature_version(fid::REPROG_CONTROLS_V4).is_some_and(|v| v >= 5);
        self.controls =
            if dev.has(fid::REPROG_CONTROLS_V4) { reprog_controls::controls(&dev).await? } else { Vec::new() };
        // Controls the kernel driver diverts and maps itself; touching them would
        // either break them or produce every press twice.
        let kernel_managed = kernel_managed_controls(node.bus, node.product_id);
        self.controls.retain(|c| !kernel_managed.contains(&c.cid));
        self.diverted = Self::read_diversions(&dev, &self.controls).await;
        let mut controls: Vec<Control> = self
            .controls
            .iter()
            .filter(|c| c.is_divertable() && !c.is_virtual() && Role::of(c.cid) != Role::Left)
            .map(|c| Control {
                key: controls::control_key(c.cid),
                name: controls::control_name(c.cid),
                role: Role::of(c.cid).key().map(str::to_string),
                gestures: c.supports_raw_xy(),
            })
            .collect();

        let mut caps = Capabilities {
            gestures: controls.iter().any(|c| c.gestures),
            battery: battery::battery_feature(&dev).is_some(),
            onboard: dev.has(fid::ONBOARD_PROFILES),
            ..Default::default()
        };
        let mut state = HardwareState::default();

        if dpi::dpi_feature(&dev).is_some() {
            match dpi::read(&dev).await {
                Ok(d) => {
                    caps.dpi = Some(DpiCaps::new(&d.range, d.default));
                    state.dpi = Some(d.current);
                }
                Err(e) => warn!("{name}: cannot read DPI: {e}"),
            }
        }
        if smartshift::smartshift_feature(&dev).is_some() {
            match smartshift::read(&dev).await {
                Ok(s) => {
                    caps.smart_shift = true;
                    caps.smart_shift_torque = s.torque.is_some();
                    caps.smart_shift_default_threshold = Some(s.default_auto_disengage);
                    state.wheel_mode = Some(s.mode);
                    state.smart_shift_threshold = Some(s.auto_disengage);
                    state.smart_shift_torque = s.torque;
                }
                Err(e) => warn!("{name}: cannot read SmartShift: {e}"),
            }
        }
        if dev.has(fid::HIRES_WHEEL) {
            if let (Ok(c), Ok(m)) = (hires_wheel::capability(&dev).await, hires_wheel::mode(&dev).await) {
                caps.smooth_scroll = true;
                caps.invert_scroll = c.has_invert;
                state.smooth_scrolling = Some(m.hires);
                state.invert_scroll = Some(m.inverted);
            }
        }
        if dev.has(fid::THUMB_WHEEL) {
            if let (Ok(info), Ok(status)) = (thumbwheel::info(&dev).await, thumbwheel::status(&dev).await) {
                caps.thumbwheel = true;
                caps.thumbwheel_tap = info.has_single_tap;
                caps.thumbwheel_touch = info.has_touch;
                state.thumbwheel_invert = Some(status.inverted);
                self.thumb_applied = Some((status.diverted, status.inverted));
                self.thumb_info = Some(info);
            }
        }
        if dev.has(fid::CHANGE_HOST) {
            if let Ok(h) = change_host::info(&dev).await {
                caps.hosts = Some(h.count);
                state.current_host = Some(h.current);
            }
        }
        if dev.has(fid::HOSTS_INFO) {
            if let Ok(hosts) = hosts_info::read(&dev).await {
                caps.host_names_writable = hosts.can_write_names;
                state.hosts = HostEntry::list(&hosts);
            }
        }
        if dev.has(fid::HAPTIC) {
            if let Ok(h) = haptic::read(&dev).await {
                caps.haptics = true;
                caps.waveforms = h.waveforms.iter().map(|w| w.to_string()).collect();
                state.haptics = Some(h.enabled);
                state.haptics_level = Some(h.level);
            }
        }
        if report_rate::report_rate_feature(&dev).is_some() {
            if let Ok(r) = report_rate::read(&dev).await {
                caps.report_rates = r.supported;
                state.report_rate = Some(r.current);
            }
        }
        let battery = battery::read(&dev).await.ok().map(Charge::from);
        // What its event nodes had to add the last time, until they are heard again.
        if let Some(before) = self.shared.registry.snapshot(&id) {
            let added = |c: &&Control| ear::code(&c.key).is_some() && !controls.iter().any(|known| known.key == c.key);
            let added: Vec<Control> = before.controls.iter().filter(added).cloned().collect();
            controls.extend(added);
            caps.scroll_speed = before.capabilities.scroll_speed;
            caps.pointer_speed = before.capabilities.pointer_speed && caps.dpi.is_none();
            caps.invert_scroll |= before.capabilities.invert_scroll;
        }

        let snap = DeviceSnapshot {
            id: id.clone(),
            name: name.clone(),
            maker: Some(if node.vendor_id == hidpp::hidraw::LENOVO_VENDOR_ID { "Lenovo" } else { "Logitech" }.into()),
            kind: serde_json::to_value(kind).ok().and_then(|k| Some(k.as_str()?.to_string())).unwrap_or_default(),
            plain: false,
            online: true,
            busy: true,
            connection: self.connection.clone(),
            battery,
            firmware,
            capabilities: caps,
            state,
            controls,
            active_profile: None,
            error: None,
        };
        let known = self.shared.config.has_device(&id);
        self.shared.config.update_device(&id, |c| {
            if !known {
                c.bindings = snap.first_bindings();
            }
            c.name = name.clone();
        });
        self.dev = Some(dev);
        self.hand.device = id.clone();
        self.shared.registry.publish(snap.clone(), &self.mailbox);
        self.shared.emit(DaemonEvent::Changed);
        let points = !["keyboard", "numpad", "remote-control"].contains(&snap.kind.as_str());
        self.snap = Some(snap);
        self.equip();
        self.shared.claims.take(self.claim.spot.clone(), &self.mailbox, points);
        info!("{name} ({id}) connected via {:?}", self.connection.transport);

        self.away = !*self.shared.present.borrow();
        if !self.away {
            self.apply_configuration().await;
        }
        // It went away while another resolution was held.
        if let Some(dpi) = self.shift_saved_dpi.take() {
            self.write_dpi(dpi).await;
        }
        self.shared.watch_battery(self.snap.as_ref(), &mut self.battery_warned);
        self.analytics.clear();
        if self.shared.monitoring() && !self.away {
            self.update_analytics(true).await;
        }
        if let Some(s) = self.snap.as_mut() {
            s.busy = false;
        }
        self.publish();
        Ok(())
    }

    /// Turns analytics key events on for every control that supports them and
    /// is not diverted, so the app can highlight presses without changing them.
    async fn update_analytics(&mut self, on: bool) {
        let Some(dev) = self.dev.clone() else { return };
        let wanted: Vec<u16> = if on {
            self.controls
                .iter()
                .filter(|c| c.flags.contains(reprog_controls::ControlFlags::ANALYTICS_KEY_EVENTS))
                .filter(|c| !self.diverted.get(&c.cid).is_some_and(|d| d.divert))
                .map(|c| c.cid)
                .collect()
        } else {
            Vec::new()
        };
        for cid in self.analytics.clone() {
            if !wanted.contains(&cid) {
                let _ = reprog_controls::set_analytics(&dev, cid, false).await;
            }
        }
        let mut enabled = Vec::new();
        for cid in wanted {
            if self.analytics.contains(&cid) || reprog_controls::set_analytics(&dev, cid, true).await.is_ok() {
                enabled.push(cid);
            }
        }
        if !enabled.is_empty() || !self.analytics.is_empty() {
            debug!("{}: analytics key events on {:04x?}", self.label(), enabled);
        }
        self.analytics = enabled;
    }

    /// Applies all hardware settings and bindings (on connect and reconnect).
    async fn apply_configuration(&mut self) {
        let settings = self.shared.config.device(&self.id()).settings;
        self.profile_dpi = None;
        self.apply_settings(settings, true).await;
        self.resolve_profile(true).await;
    }

    /// Something was set: writes what is different.
    async fn configure(&mut self) {
        if !self.ready() {
            return;
        }
        let settings = self.shared.config.device(&self.id()).settings;
        let turned = settings.thumbwheel_invert != self.settings.thumbwheel_invert;
        self.apply_settings(settings, false).await;
        self.resolve_profile(false).await;
        if turned {
            self.apply_thumbwheel().await;
        }
        self.publish();
    }

    /// Reads how each divertable control currently reports, so only real
    /// differences are written (and leftovers from a crashed run are undone).
    async fn read_diversions(dev: &Device, controls: &[reprog_controls::ControlInfo]) -> HashMap<u16, Diversion> {
        let mut map = HashMap::new();
        for c in controls.iter().filter(|c| c.is_divertable()) {
            if let Ok(r) = reprog_controls::reporting(dev, c.cid).await {
                map.insert(
                    c.cid,
                    Diversion {
                        divert: r.flags.contains(reprog_controls::ReportingFlags::DIVERTED),
                        raw_xy: r.flags.contains(reprog_controls::ReportingFlags::RAW_XY_DIVERTED),
                    },
                );
            }
        }
        map
    }

    async fn on_online(&mut self, online: bool) {
        if !online {
            self.pressed.clear();
            self.hand.let_go();
            self.set_offline();
            return;
        }
        debug!("{} back online, re-applying configuration", self.label());
        // The device may have lost volatile settings; start from scratch.
        if let Err(e) = self.init().await {
            warn!("{}: re-initialization failed: {e}", self.label());
            self.set_offline();
        }
    }

    fn set_offline(&mut self) {
        if let Some(s) = self.snap.take() {
            self.snap = Some(s.away());
        }
        self.publish();
    }

    fn publish(&mut self) {
        let Some(snap) = &self.snap else { return };
        self.shared.registry.publish(snap.clone(), &self.mailbox);
        self.shared.emit(DaemonEvent::Changed);
    }

    // ---------------------------------------------------------------- event nodes

    /// These are its event nodes now, and they may be opened.
    fn listen(&mut self, nodes: Vec<MouseNode>) {
        self.ears.listen(nodes);
        self.equip();
        self.plan_ears();
        self.publish();
    }

    /// Whether HID++ tells about a button, or could hand it over.
    fn is_hidpp(&self, key: &str) -> bool {
        self.controls.iter().any(|c| c.is_divertable() && controls::control_key(c.cid) == key)
    }

    /// Adds what the event nodes can do that HID++ can't.
    fn equip(&mut self) {
        if self.ears.nodes().is_empty() {
            return;
        }
        // One that can't hand over any of its buttons has them all here.
        let named: &[&str] =
            if self.controls.is_empty() { &["right", "middle", "back", "forward"] } else { &["right"] };
        let named = named.iter().filter(|key| !self.is_hidpp(key)).filter_map(|key| ear::code(key));
        let mut heard: Vec<Control> = named.filter(|code| self.ears.has(*code)).map(ear::control).collect();
        let Some(mut snap) = self.snap.take() else { return };
        let found = |c: &Control| c.key.starts_with("button-");
        heard.extend(snap.controls.iter().filter(|c| found(c)).cloned());
        snap.controls.retain(|c| ear::code(&c.key).is_none() || self.is_hidpp(&c.key));
        snap.controls.splice(0..0, heard);
        let (caps, wheel) = (&mut snap.capabilities, self.ears.has_wheel());
        caps.gestures = snap.controls.iter().any(|c| c.gestures);
        caps.scroll_speed = wheel;
        caps.pointer_speed = caps.dpi.is_none();
        caps.invert_scroll = snap.state.invert_scroll.is_some() || wheel;
        self.snap = Some(snap);
    }

    fn plan_ears(&mut self) {
        let Some(snap) = &self.snap else { return };
        let config = self.shared.config.device(&snap.id);
        let buttons: BTreeSet<u16> = snap.controls.iter().filter_map(|c| ear::code(&c.key)).collect();
        let own = Own {
            buttons: buttons.into_iter().filter(|code| !self.is_hidpp(&ear::key(*code))).collect(),
            pointer_speed: snap.capabilities.dpi.is_none(),
            scroll_speed: true,
            invert_scroll: snap.state.invert_scroll.is_none(),
            tilt: false,
        };
        self.ears.plan(Plan::new(&own, &self.bindings, &config, &self.shared.config.general()));
    }

    async fn on_heard(&mut self, heard: Heard) {
        match heard {
            Heard::Button { code, pressed, taken } => {
                let key = ear::key(code);
                let is = |c: &reprog_controls::ControlInfo| controls::control_key(c.cid) == key;
                if !taken && self.controls.iter().any(|c| is(c) && self.analytics.contains(&c.cid)) {
                    return;
                }
                if self.controls.is_empty() && code >= evdev::KeyCode::BTN_FORWARD.0 {
                    self.found(ear::control(code));
                }
                self.hand.button(&self.ears, &self.bindings, code, pressed, taken).await;
            }
            Heard::Motion { dx, dy } => {
                let dpi = self.snap.as_ref().and_then(|s| s.state.dpi).unwrap_or(1000);
                self.hand.motion(dx, dy, dpi).await;
            }
            Heard::Trouble(trouble) => {
                if let Some(snap) = self.snap.as_mut() {
                    snap.error = trouble;
                }
                self.publish();
            }
            Heard::Gone => self.hand.let_go(),
        }
    }

    /// One more button that was pressed for the first time.
    fn found(&mut self, control: Control) {
        let Some(snap) = self.snap.as_mut().filter(|s| !s.controls.iter().any(|c| c.key == control.key)) else {
            return;
        };
        snap.controls.push(control);
        self.plan_ears();
        self.publish();
    }

    /// Lets go of everything that is held, while the device can still be told.
    async fn let_go(&mut self) {
        self.pressed.clear();
        self.hand.let_go();
        self.ears.close();
        if let Some(dpi) = self.shift_saved_dpi.take() {
            self.write_dpi(dpi).await;
        }
    }

    // ---------------------------------------------------------------- settings

    /// Writes settings to the device: all of them, or only what differs from the last time. A setting that was taken
    /// away goes back to what the device calls its default, where it says one.
    async fn apply_settings(&mut self, s: DeviceSettings, all: bool) {
        let old = std::mem::replace(&mut self.settings, s.clone());
        let (Some(dev), Some(snap)) = (self.dev.clone(), self.snap.clone()) else { return };
        let (caps, now) = (snap.capabilities, snap.state);
        let mut errors = Vec::new();

        if let Some(c) = caps.dpi.as_ref().filter(|_| all || s.dpi != old.dpi) {
            // While an app has a resolution of its own, that one counts.
            let wanted = s.dpi.or(old.dpi.and(Some(c.default_value))).filter(|_| self.profile_dpi.is_none());
            if let Some(value) = wanted.map(|v| c.snap(v)) {
                match dpi::set(&dev, value).await {
                    Ok(()) => self.state_mut(|st| st.dpi = Some(value)),
                    Err(e) => errors.push(format!("DPI: {e}")),
                }
            }
        }
        let wheel = |s: &DeviceSettings| (s.wheel_mode, s.smart_shift, s.smart_shift_threshold, s.smart_shift_torque);
        if caps.smart_shift && (all || wheel(&s) != wheel(&old)) {
            let mode = s.wheel_mode.map(|m| match m {
                WheelModeSetting::Ratchet => smartshift::WheelMode::Ratchet,
                WheelModeSetting::FreeSpin => smartshift::WheelMode::FreeSpin,
            });
            let default = caps.smart_shift_default_threshold.unwrap_or(10).clamp(1, SMARTSHIFT_MAX_THRESHOLD);
            let disengage = match (s.smart_shift, s.smart_shift_threshold) {
                (Some(false), _) => Some(smartshift::ALWAYS_RATCHET),
                (_, Some(t)) => Some(t.clamp(1, SMARTSHIFT_MAX_THRESHOLD)),
                (Some(true), None) => Some(
                    now.smart_shift_threshold
                        .filter(|t| ![0, smartshift::ALWAYS_RATCHET].contains(t))
                        .unwrap_or(default),
                ),
                (None, None) => old.smart_shift.is_some().then_some(default),
            };
            let torque = s.smart_shift_torque.filter(|_| caps.smart_shift_torque).map(|t| t.clamp(1, 100));
            if mode.is_some() || disengage.is_some() || torque.is_some() {
                match smartshift::write(&dev, mode, disengage, torque).await {
                    Ok(()) => {
                        if let Ok(now) = smartshift::read(&dev).await {
                            self.state_mut(|st| {
                                st.wheel_mode = Some(now.mode);
                                st.smart_shift_threshold = Some(now.auto_disengage);
                                st.smart_shift_torque = now.torque;
                            });
                        }
                    }
                    Err(e) => errors.push(format!("SmartShift: {e}")),
                }
            }
        }
        let scroll = |s: &DeviceSettings| (s.smooth_scroll, s.invert_scroll);
        if caps.smooth_scroll && (all || scroll(&s) != scroll(&old)) && (scroll(&s), scroll(&old)) != Default::default()
        {
            let mode = hires_wheel::WheelMode {
                diverted: false,
                hires: s.smooth_scroll.or(now.smooth_scrolling).unwrap_or(true),
                inverted: s.invert_scroll.or(old.invert_scroll.and(Some(false))).or(now.invert_scroll).unwrap_or(false),
            };
            match hires_wheel::set_mode(&dev, mode).await {
                Ok(m) => self.state_mut(|st| {
                    st.smooth_scrolling = Some(m.hires);
                    st.invert_scroll = Some(m.inverted);
                }),
                Err(e) => errors.push(format!("Scroll wheel: {e}")),
            }
        }
        let haptics = |s: &DeviceSettings| (s.haptics, s.haptics_level);
        if caps.haptics && (all || haptics(&s) != haptics(&old)) && haptics(&s) != (None, None) {
            let enabled = s.haptics.or(now.haptics).unwrap_or(true);
            let level = s.haptics_level.or(now.haptics_level).unwrap_or(50);
            match haptic::set(&dev, enabled, level).await {
                Ok(()) => self.state_mut(|st| {
                    st.haptics = Some(enabled);
                    st.haptics_level = Some(level);
                }),
                Err(e) => errors.push(format!("Haptics: {e}")),
            }
        }
        if caps.onboard && (all || s.host_mode != old.host_mode) {
            if let Some(host) = s.host_mode.or(old.host_mode.and(Some(false))) {
                let mode = if host { onboard_profiles::Mode::Host } else { onboard_profiles::Mode::Onboard };
                if let Err(e) = onboard_profiles::set_mode(&dev, mode).await {
                    errors.push(format!("Onboard memory: {e}"));
                }
            }
        }
        if all || s.report_rate != old.report_rate {
            if let Some(rate) = s.report_rate.filter(|r| caps.report_rates.contains(r)) {
                match report_rate::set(&dev, rate).await {
                    Ok(()) => self.state_mut(|st| st.report_rate = Some(rate)),
                    Err(e) => errors.push(format!("Report rate: {e}")),
                }
            }
        }
        let error = (!errors.is_empty()).then(|| errors.join("; "));
        if let Some(e) = &error {
            warn!("{}: {e}", self.label());
        }
        if let Some(snap) = self.snap.as_mut() {
            snap.error = error;
        }
    }

    fn state_mut(&mut self, f: impl FnOnce(&mut HardwareState)) {
        if let Some(s) = self.snap.as_mut() {
            f(&mut s.state);
        }
    }

    // ---------------------------------------------------------------- bindings

    /// Picks the application profile for the focused app and applies the resulting bindings.
    async fn resolve_profile(&mut self, force: bool) {
        let config = self.shared.config.device(&self.id());
        let (profile, bindings) = hand::in_effect(&config, &self.shared.config.general(), &self.app);
        let (profile, profile_dpi) = (profile.map(|p| p.id.clone()), profile.and_then(|p| p.dpi));
        let active = self.snap.as_ref().and_then(|s| s.active_profile.clone());
        if !force && profile == active && bindings == self.bindings && profile_dpi == self.profile_dpi {
            // How fast it goes may be different all the same.
            return self.plan_ears();
        }
        if profile != active {
            debug!("{}: profile {profile:?} for {:?}", self.label(), self.app.app_id);
        }
        if let Some(snap) = self.snap.as_mut() {
            snap.active_profile = profile;
        }
        self.bindings = bindings;
        self.plan_ears();
        if self.pressed.is_empty() {
            self.apply_bindings().await;
        } else {
            // Changing diversion while a control is held would lose its release.
            self.bindings_dirty = true;
        }
        if profile_dpi != self.profile_dpi {
            self.profile_dpi = profile_dpi;
            let default = self.snap.as_ref().and_then(|s| s.capabilities.dpi.as_ref()).map(|c| c.default_value);
            if let Some(v) = profile_dpi.or(config.settings.dpi).or(default) {
                self.write_dpi(v).await;
            }
        }
    }

    fn binding_for(&self, cid: u16) -> Action {
        self.bindings.buttons.get(&controls::control_key(cid)).cloned().unwrap_or_default()
    }

    /// Whether a binding zooms by pinching.
    fn uses_pinch(&self) -> bool {
        let zoom_gesture = |a: &Action| matches!(a, Action::Gestures(set) if set.mode == GestureMode::Zoom);
        matches!(self.bindings.thumbwheel, Some(ThumbwheelBinding::Zoom { .. }))
            || self.bindings.buttons.values().any(zoom_gesture)
    }

    async fn apply_bindings(&mut self) {
        self.bindings_dirty = false;
        let Some(dev) = self.dev.clone().filter(|_| self.ready()) else { return };
        if self.uses_pinch() {
            if let Some(input) = self.shared.executor.input() {
                input.prepare_pinch();
            }
        }
        for c in self.controls.iter().filter(|c| c.is_divertable()) {
            let action = self.bindings.buttons.get(&controls::control_key(c.cid)).cloned().unwrap_or_default();
            let want =
                Diversion { divert: action.needs_divert(), raw_xy: action.needs_motion() && c.supports_raw_xy() };
            let current = self.diverted.get(&c.cid).copied();
            // Unknown state and nothing wanted: leave the control alone.
            if current == Some(want) || (current.is_none() && !want.divert) {
                continue;
            }
            let change = reprog_controls::ReportingChange {
                divert: Some(want.divert),
                raw_xy: c.supports_raw_xy().then_some(want.raw_xy),
                ..Default::default()
            };
            match reprog_controls::set_reporting(&dev, c.cid, change).await {
                Ok(()) => {
                    self.diverted.insert(c.cid, want);
                }
                Err(e) => warn!("{}: cannot divert {}: {e}", self.label(), controls::control_name(c.cid)),
            }
        }
        self.apply_thumbwheel().await;
        if self.shared.monitoring() {
            // Diverted controls report presses themselves; keep analytics for the rest.
            self.update_analytics(true).await;
        }
        self.publish();
    }

    fn effective_thumbwheel(&self) -> ThumbwheelBinding {
        let binding = self.bindings.thumbwheel.clone().unwrap_or_default();
        let tap = self.bindings.thumbwheel_tap.as_ref().is_some_and(|a| a.needs_divert());
        // While the app watches, the wheel is diverted so it can light up.
        let watched = self.shared.monitoring() && self.shared.input_available();
        match binding {
            // Diverted only for taps or the app: keep scrolling at native speed in software.
            ThumbwheelBinding::Native if tap || watched => ThumbwheelBinding::Scroll { speed: 1.0 },
            other => other,
        }
    }

    /// Shows the thumb wheel as pressed in the app while it turns.
    fn light_thumbwheel(&mut self, on: bool) {
        let was = self.thumb_lit_until.is_some();
        self.thumb_lit_until = on.then(|| Instant::now() + Duration::from_millis(350));
        if was != on {
            self.shared.emit(DaemonEvent::Button { device: self.id(), control: "thumbwheel".into(), pressed: on });
        }
    }

    async fn apply_thumbwheel(&mut self) {
        let (Some(info), Some(dev)) = (self.thumb_info, self.dev.clone()) else { return };
        let binding = self.effective_thumbwheel();
        let divert = binding != ThumbwheelBinding::Native;
        let current = self.snap.as_ref().and_then(|s| s.state.thumbwheel_invert).unwrap_or(false);
        let invert = self.settings.thumbwheel_invert.unwrap_or(current);
        // While diverted, inversion is done in software so it applies to actions too.
        let wanted = (divert, !divert && invert);
        if self.thumb_applied != Some(wanted) {
            match thumbwheel::set_reporting(&dev, wanted.0, wanted.1).await {
                Ok(()) => self.thumb_applied = Some(wanted),
                Err(e) => warn!("{}: cannot configure the thumb wheel: {e}", self.label()),
            }
        }
        self.state_mut(|st| st.thumbwheel_invert = Some(invert));
        self.thumb = divert.then(|| ThumbwheelTracker::new(binding, &info).inverted(invert));
    }

    /// Our user left or came back to the seat (fast user switching).
    async fn on_presence(&mut self, present: bool) {
        if present != self.away {
            return;
        }
        if !present {
            info!("{}: handing the device back while another user is active", self.label());
            self.let_go().await;
            self.restore().await;
            self.diverted.clear();
            self.away = true;
        } else {
            self.away = false;
            // Somebody else may have changed the device meanwhile.
            self.resync().await;
        }
        self.publish();
    }

    /// Reads back what is diverted and applies the configuration again.
    async fn resync(&mut self) {
        let Some(dev) = self.dev.clone().filter(|_| self.ready()) else { return };
        self.diverted = Self::read_diversions(&dev, &self.controls).await;
        if let Ok(st) = thumbwheel::status(&dev).await {
            self.thumb_applied = Some((st.diverted, st.inverted));
        }
        self.apply_configuration().await;
        if self.shared.monitoring() {
            self.update_analytics(true).await;
        }
    }

    // ---------------------------------------------------------------- events

    async fn on_report(&mut self, report: Report) {
        if self.away || !report.is_feature_event() {
            return;
        }
        let Some(feature) = self.dev.as_ref().and_then(|d| d.feature_at(report.feature_index())) else { return };
        let params = Params::from(&report);
        let function = report.function();
        match feature {
            fid::REPROG_CONTROLS_V4 => match reprog_controls::decode_event(function, &params) {
                Some(reprog_controls::Event::DivertedButtons(cids)) => self.on_buttons(cids).await,
                Some(reprog_controls::Event::RawXy { dx, dy }) => {
                    let dpi = self.snap.as_ref().and_then(|s| s.state.dpi).unwrap_or(1000);
                    self.hand.motion(dx.into(), dy.into(), dpi).await;
                }
                Some(reprog_controls::Event::Analytics(events)) => {
                    debug!("{}: analytics {:02x?}", self.label(), params.as_slice());
                    for (cid, pressed) in events {
                        if self.analytics.contains(&cid) {
                            let control = controls::control_key(cid);
                            self.shared.emit(DaemonEvent::Button { device: self.id(), control, pressed });
                        }
                    }
                }
                _ => {}
            },
            fid::THUMB_WHEEL => {
                if let Some(ev) = thumbwheel::decode_event(function, &params) {
                    self.on_thumbwheel(ev).await;
                }
            }
            fid::HIRES_WHEEL => {
                if let Some(hires_wheel::Event::Ratchet(engaged)) = hires_wheel::decode_event(function, &params) {
                    let mode = if engaged { smartshift::WheelMode::Ratchet } else { smartshift::WheelMode::FreeSpin };
                    self.state_mut(|st| st.wheel_mode = Some(mode));
                    self.publish();
                }
            }
            fid::UNIFIED_BATTERY | fid::BATTERY_STATUS | fid::BATTERY_VOLTAGE if function == 0 => {
                if let Some(b) = battery::decode_event(feature, &params) {
                    self.set_battery(b);
                }
            }
            fid::WIRELESS_DEVICE_STATUS
                if wireless_status::decode_event(function, &params).is_some_and(|ev| ev.reconfiguration_needed) =>
            {
                info!("{} asks for reconfiguration", self.label());
                self.resync().await;
            }
            _ => {}
        }
    }

    async fn on_buttons(&mut self, now: Vec<u16>) {
        let before = std::mem::replace(&mut self.pressed, now.clone());
        for cid in before.iter().filter(|c| !now.contains(c)) {
            if self.hand.release(&controls::control_key(*cid)).await {
                self.shared.executor.run(&Self::native_action(*cid), Some(&self.mailbox));
            }
        }
        for cid in now.into_iter().filter(|c| !before.contains(c)) {
            let action = match self.binding_for(cid) {
                Action::Default => Self::native_action(cid),
                set => set,
            };
            self.hand.press(&controls::control_key(cid), action, self.skip_first_motion);
        }
        if self.pressed.is_empty() && self.bindings_dirty {
            self.apply_bindings().await;
        }
    }

    /// What a control does natively, for controls that are diverted without a binding.
    fn native_action(cid: u16) -> Action {
        let button = |button| Action::Mouse { button };
        match Role::of(cid) {
            Role::Middle => button(MouseButton::Middle),
            Role::Back => button(MouseButton::Back),
            Role::Forward => button(MouseButton::Forward),
            Role::Left => button(MouseButton::Left),
            Role::Right => button(MouseButton::Right),
            Role::ModeShift => Action::builtin("wheel-mode-toggle"),
            Role::ScrollLeft => Action::builtin("scroll-left"),
            Role::ScrollRight => Action::builtin("scroll-right"),
            _ => Action::None,
        }
    }

    async fn on_thumbwheel(&mut self, ev: thumbwheel::Event) {
        if self.shared.monitoring() {
            if ev.rotation != 0 {
                self.light_thumbwheel(true);
            } else if ev.status == thumbwheel::RotationStatus::Stop {
                self.light_thumbwheel(false);
            }
        }
        let Some(tracker) = self.thumb.as_mut() else { return };
        let outputs = tracker.event(&ev);
        let executor = &self.shared.executor;
        for out in outputs {
            match out {
                ThumbOutput::Scroll(h) => {
                    if let Some(input) = executor.input() {
                        input.scroll(0, h);
                    }
                }
                ThumbOutput::Zoom(factor) => executor.pinch(factor as f64).await,
                ThumbOutput::ZoomEnd => executor.end_pinch(),
                ThumbOutput::Step(dir) => {
                    if let Some(ThumbwheelBinding::Actions { left, right, .. }) = &self.bindings.thumbwheel {
                        let action = if dir == crate::actions::Direction::Left { left } else { right };
                        executor.run(action, Some(&self.mailbox));
                    }
                }
                ThumbOutput::Tap => {
                    if let Some(action) = &self.bindings.thumbwheel_tap {
                        for pressed in [true, false] {
                            let control = "thumbwheel-tap".into();
                            self.shared.emit(DaemonEvent::Button { device: self.id(), control, pressed });
                        }
                        executor.run(action, Some(&self.mailbox));
                    }
                }
            }
        }
    }

    // ---------------------------------------------------------------- device actions

    async fn write_dpi(&mut self, value: u16) -> Option<u16> {
        let dev = self.dev.clone()?;
        let value = self.snap.as_ref()?.capabilities.dpi.as_ref()?.snap(value);
        match dpi::set(&dev, value).await {
            Ok(()) => {
                self.state_mut(|st| st.dpi = Some(value));
                self.publish();
                Some(value)
            }
            Err(e) => {
                warn!("{}: cannot set DPI: {e}", self.label());
                None
            }
        }
    }

    /// DPI values cycled through by the DPI actions.
    fn dpi_presets(&self) -> Vec<u16> {
        let Some(caps) = self.snap.as_ref().and_then(|s| s.capabilities.dpi.as_ref()) else { return Vec::new() };
        let usual = [400, 800, 1200, 1600, 2400, 3200, 4000].into_iter().filter(|v| (caps.min..=caps.max).contains(v));
        let configured = &self.settings.dpi_presets;
        let presets: Vec<u16> = if configured.len() >= 2 { configured.clone() } else { usual.collect() };
        let mut presets: Vec<u16> = presets.into_iter().map(|v| caps.snap(v)).collect();
        presets.sort_unstable();
        presets.dedup();
        presets
    }

    async fn set_user_dpi(&mut self, value: u16) {
        if let Some(v) = self.write_dpi(value).await {
            self.settings.dpi = Some(v);
            self.shared.config.update_device(&self.id(), |c| c.settings.dpi = Some(v));
            self.shared.osd(format!("Pointer speed {v} DPI"));
        }
    }

    /// Changes a setting from the device itself.
    async fn set_own(&mut self, change: impl FnOnce(&mut DeviceSettings)) {
        let settings = self.shared.config.update_device(&self.id(), |c| {
            change(&mut c.settings);
            c.settings.clone()
        });
        self.apply_settings(settings, false).await;
        self.publish();
    }

    async fn device_request(&mut self, req: DeviceRequest) {
        if !self.ready() {
            return;
        }
        match req {
            DeviceRequest::SetDpi(v) => self.set_user_dpi(v).await,
            DeviceRequest::ShiftDpi(Some(v)) => {
                if self.shift_saved_dpi.is_none() {
                    self.shift_saved_dpi = self.snap.as_ref().and_then(|s| s.state.dpi);
                }
                self.write_dpi(v).await;
            }
            DeviceRequest::ShiftDpi(None) => {
                if let Some(v) = self.shift_saved_dpi.take() {
                    self.write_dpi(v).await;
                }
            }
            DeviceRequest::SwitchHost(host) => {
                if let Err(e) = self.switch_host(host).await {
                    warn!("{}: {e}", self.label());
                }
            }
            DeviceRequest::Op(op) => self.device_op(op).await,
        }
    }

    async fn switch_host(&mut self, host: u8) -> Outcome {
        let (Some(dev), Some(snap)) = (&self.dev, &self.snap) else { return Ok(()) };
        if host >= snap.capabilities.hosts.unwrap_or(0) {
            return Err(format!("This mouse has no computer {}.", host as u16 + 1));
        }
        info!("{}: switching to host {}", snap.name, host + 1);
        change_host::switch_to(dev, host).await.map_err(|e| e.to_string())
    }

    async fn device_op(&mut self, op: DeviceOp) {
        let (Some(dev), Some(snap)) = (self.dev.clone(), self.snap.clone()) else { return };
        let (caps, state) = (&snap.capabilities, &snap.state);
        match op {
            DeviceOp::DpiCycle | DeviceOp::DpiUp | DeviceOp::DpiDown => {
                let presets = self.dpi_presets();
                let (Some(&first), Some(&last)) = (presets.first(), presets.last()) else { return };
                let current = state.dpi.unwrap_or(first);
                let up = presets.iter().copied().find(|v| *v > current);
                let next = match op {
                    DeviceOp::DpiCycle => up.unwrap_or(first),
                    DeviceOp::DpiUp => up.unwrap_or(last),
                    _ => presets.iter().rev().copied().find(|v| *v < current).unwrap_or(first),
                };
                self.set_user_dpi(next).await;
            }
            DeviceOp::WheelModeToggle if caps.smart_shift => {
                let (next, label) = match state.wheel_mode {
                    Some(smartshift::WheelMode::FreeSpin) => (smartshift::WheelMode::Ratchet, "Ratchet"),
                    _ => (smartshift::WheelMode::FreeSpin, "Free spin"),
                };
                if smartshift::write(&dev, Some(next), None, None).await.is_ok() {
                    self.state_mut(|st| st.wheel_mode = Some(next));
                    self.publish();
                    self.shared.osd(label);
                }
            }
            DeviceOp::SmartShiftToggle if caps.smart_shift => {
                let on = state.smart_shift_threshold.is_some_and(|t| t != smartshift::ALWAYS_RATCHET);
                self.set_own(|s| s.smart_shift = Some(!on)).await;
                self.shared.osd(if on { "SmartShift off" } else { "SmartShift on" });
            }
            DeviceOp::SmoothScrollToggle if caps.smooth_scroll => {
                let on = state.smooth_scrolling == Some(true);
                self.set_own(|s| s.smooth_scroll = Some(!on)).await;
                self.shared.osd(if on { "Smooth scrolling off" } else { "Smooth scrolling on" });
            }
            DeviceOp::InvertScrollToggle if caps.invert_scroll => {
                let on = state.invert_scroll == Some(true);
                self.set_own(|s| s.invert_scroll = Some(!on)).await;
                self.shared.osd(if on { "Scrolling as usual" } else { "Scrolling reversed" });
            }
            DeviceOp::ShowBattery => self.shared.show_battery(&snap),
            DeviceOp::NextHost => {
                let count = caps.hosts.unwrap_or(0);
                if count > 1 {
                    let next = (state.current_host.unwrap_or(0) + 1) % count;
                    let _ = self.switch_host(next).await;
                }
            }
            _ => debug!("{}: {op:?} is not there", snap.name),
        }
    }

    // ---------------------------------------------------------------- battery

    fn set_battery(&mut self, b: battery::Battery) {
        if let Some(s) = self.snap.as_mut() {
            s.battery = Some(b.into());
        }
        self.shared.watch_battery(self.snap.as_ref(), &mut self.battery_warned);
        self.publish();
    }

    async fn refresh_battery(&mut self) {
        let Some(dev) = self.dev.clone() else { return };
        if self.snap.as_ref().is_some_and(|s| s.online && s.capabilities.battery) {
            if let Ok(b) = battery::read(&dev).await {
                self.set_battery(b);
            }
        }
    }

    // ---------------------------------------------------------------- commands

    async fn on_command(&mut self, cmd: Command) -> Outcome {
        let Some(dev) = self.dev.clone().filter(|_| self.ready()) else { return Err("This mouse is asleep.".into()) };
        match cmd {
            Command::SwitchHost(host) => self.switch_host(host).await,
            Command::SetHostName(host, name) => {
                hosts_info::set_host_name(&dev, host, &name).await.map_err(|e| e.to_string())?;
                if let Ok(hosts) = hosts_info::read(&dev).await {
                    self.state_mut(|st| st.hosts = HostEntry::list(&hosts));
                }
                self.publish();
                Ok(())
            }
            Command::PlayHaptic(name) => {
                let waveform = haptic::waveform(&name).ok_or_else(|| format!("There is no tap called {name:?}."))?;
                haptic::play(&dev, waveform).await.map_err(|e| e.to_string())
            }
        }
    }

    /// Restores native behaviour before the service exits.
    async fn restore(&mut self) {
        let Some(dev) = self.dev.clone() else { return };
        for cid in std::mem::take(&mut self.analytics) {
            let _ = reprog_controls::set_analytics(&dev, cid, false).await;
        }
        for (cid, d) in self.diverted.clone() {
            if d.divert || d.raw_xy {
                let native = reprog_controls::ReportingChange::divert(false, false);
                let _ = reprog_controls::set_reporting(&dev, cid, native).await;
            }
        }
        if let Some((true, _)) = self.thumb_applied {
            let invert = self.settings.thumbwheel_invert.unwrap_or(false);
            let _ = thumbwheel::set_reporting(&dev, false, invert).await;
        }
    }
}
