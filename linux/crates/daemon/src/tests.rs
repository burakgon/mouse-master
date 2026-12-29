//! End to end tests: the real device actors driven by simulated hardware.
//!
//! Each test runs the full stack — channel, receiver handling, actor,
//! gestures, executor — against `hidpp::sim`, speaks to it like the window
//! does, and records the input the service would have sent to uinput.

use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use evdev::KeyCode as K;
use hidpp::receiver::ReceiverKind;
use hidpp::sim::{DeviceSpec, SimCommand, SimHandle, Topology};
use serde_json::{Value, json};
use tokio::sync::{Notify, broadcast, watch};

use crate::actions::exec::Executor;
use crate::config::ConfigStore;
use crate::conflicts::{self, Conflict};
use crate::contract::Reply;
use crate::devices::snapshot::{DeviceSnapshot, Transport};
use crate::devices::{DaemonEvent, DeviceMsg, Shared, node};
use crate::env::Desktop;
use crate::input::{Recorded, RecordingInput, SharedInput};
use crate::memory::Memory;
use crate::notify::Notifier;
use crate::window::ActiveApp;

mod plain;
mod real;

const DIRECT: u8 = 0xFF;
const GESTURE: u16 = 0x00C3;
const BACK: u16 = 0x0053;
const FORWARD: u16 = 0x0056;
const MODE_SHIFT: u16 = 0x00C4;

pub struct Harness {
    pub shared: Arc<Shared>,
    input: Arc<RecordingInput>,
    app: watch::Sender<ActiveApp>,
    present: watch::Sender<bool>,
    events: broadcast::Receiver<DaemonEvent>,
    _dir: tempfile::TempDir,
}

impl Harness {
    pub fn new() -> Harness {
        let dir = tempfile::tempdir().unwrap();
        let config = ConfigStore::open(dir.path().join("config.toml"));
        let input = Arc::new(RecordingInput::default());
        let (_desktop_tx, desktop_rx) = watch::channel(Desktop::Other);
        let executor = Executor::new(Some(input.clone() as SharedInput), None, desktop_rx.clone());
        let notifier = Notifier::new(None, desktop_rx);
        let (app, app_rx) = watch::channel(ActiveApp::default());
        let (present, present_rx) = watch::channel(true);
        let (events_tx, events) = broadcast::channel(512);
        let shared = Arc::new(Shared {
            config,
            executor,
            notifier,
            registry: Default::default(),
            claims: Default::default(),
            events: events_tx,
            active_app: app_rx,
            follows_apps: watch::channel(true).1,
            present: present_rx,
            clients: Default::default(),
            monitoring: Default::default(),
            conflicts: Default::default(),
            denied: Default::default(),
            down: Default::default(),
            updates: Default::default(),
            memory: Memory::open(dir.path().join("state.json"), &dir.path().join("config.toml")),
            quit: Notify::new(),
        });
        Harness { shared, input, app, present, events, _dir: dir }
    }

    fn sim(&self, topology: Topology) -> SimHandle {
        node::spawn_sim(self.shared.clone(), topology).unwrap()
    }

    /// A simulated MX Master 3S over Bluetooth, set up and ready.
    async fn master(&self) -> (SimHandle, String) {
        let sim = self.sim(Topology::Direct(DeviceSpec::mx_master_3s()));
        (sim, self.device("MX Master 3S").await.id)
    }

    /// Waits until a device with the given name is online and initialized.
    async fn device(&self, name: &str) -> DeviceSnapshot {
        let ready = |s: &&Arc<DeviceSnapshot>| s.name == name && s.online && !s.busy;
        self.eventually(|| self.shared.registry.snapshots().iter().find(ready).map(|s| (**s).clone()))
            .await
            .unwrap_or_else(|| panic!("{name} did not come online"))
    }

    pub async fn eventually<T>(&self, mut f: impl FnMut() -> Option<T>) -> Option<T> {
        for _ in 0..200 {
            if let Some(v) = f() {
                return Some(v);
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        None
    }

    /// What a client asks for, in the words of the contract.
    async fn ask(&self, request: Value) -> Reply {
        let reply = self.shared.answer(serde_json::from_value(request).unwrap()).await;
        self.settle().await;
        reply
    }

    pub async fn say(&self, request: Value) {
        let reply = self.ask(request.clone()).await;
        assert!(reply.ok, "{request}: {:?}", reply.error);
    }

    /// Changes something in what is set for a device like the window does: all of it goes back. `null` takes it away.
    pub async fn set(&self, id: &str, path: &str, value: Value) {
        let mut config = serde_json::to_value(self.shared.config.device(id)).unwrap();
        let (parent, key) = path.rsplit_once('/').unwrap();
        let parent = config.pointer_mut(parent).unwrap_or_else(|| panic!("no {parent}")).as_object_mut().unwrap();
        match value {
            Value::Null => parent.remove(key),
            value => parent.insert(key.into(), value),
        };
        self.say(json!({ "cmd": "set-device-config", "device": id, "deviceConfig": config })).await;
    }

    pub async fn bind(&self, id: &str, control: &str, action: Value) {
        self.set(id, &format!("/bindings/buttons/{control}"), action).await;
    }

    /// Waits for recorded input to settle and returns it.
    pub async fn input(&self) -> Vec<Recorded> {
        let mut all = Vec::new();
        let mut quiet = 0;
        while quiet < 5 {
            tokio::time::sleep(Duration::from_millis(10)).await;
            let batch = self.input.take();
            if batch.is_empty() {
                quiet += 1;
            } else {
                quiet = 0;
                all.extend(batch);
            }
        }
        all
    }

    /// Lets the simulation and the actor process everything sent so far.
    pub async fn settle(&self) {
        tokio::time::sleep(Duration::from_millis(60)).await;
    }

    /// The presses that clients were told since the last time.
    fn presses(&mut self) -> Vec<(String, bool)> {
        let mut presses = Vec::new();
        while let Ok(ev) = self.events.try_recv() {
            if let DaemonEvent::Button { control, pressed, .. } = ev {
                presses.push((control, pressed));
            }
        }
        presses
    }

    fn monitor(&self, on: bool) {
        self.shared.monitoring.store(on, Ordering::Relaxed);
        self.shared.tell_all(|| DeviceMsg::Monitor(on));
    }
}

fn keys(keys: &[&str]) -> Value {
    json!({ "type": "keys", "keys": keys })
}

fn tap(keys: &[K]) -> Vec<Recorded> {
    let mut v: Vec<Recorded> = keys.iter().map(|k| Recorded::Key(*k, true)).collect();
    v.extend(keys.iter().rev().map(|k| Recorded::Key(*k, false)));
    v
}

fn scrolled(input: &[Recorded]) -> (i32, i32) {
    let each = input.iter().map(|r| if let Recorded::Scroll(v, h) = r { (*v, *h) } else { (0, 0) });
    each.fold((0, 0), |sum, s| (sum.0 + s.0, sum.1 + s.1))
}

/// Raw counts for a distance in millimetres at 1000 DPI.
fn mm(v: f32) -> i16 {
    (v / 25.4 * 1000.0).round() as i16
}

/// How a control reports: 0x01 diverted, 0x10 with its motion, 0x100 analytics.
async fn reporting(sim: &SimHandle, cid: u16) -> u16 {
    sim.snapshot(DIRECT).await.unwrap().reporting.get(&cid).copied().unwrap_or(0)
}

#[tokio::test]
async fn first_connection_sets_up_gestures() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    assert_eq!(id, "b034-5C8F7AF8");
    let dev = h.device("MX Master 3S").await;
    assert_eq!((dev.maker.as_deref(), dev.kind.as_str()), (Some("Logitech"), "mouse"));
    assert!(!dev.controls.iter().any(|c| c.key == "left"));
    let config = h.shared.config.device(&id);
    assert_eq!(config.name, "MX Master 3S");
    assert!(matches!(config.bindings.buttons.get("gesture"), Some(crate::actions::Action::Gestures(_))));
    // The gesture button is diverted with raw XY; nothing else is touched.
    assert_eq!(reporting(&sim, GESTURE).await, 0x11);
    assert_eq!(reporting(&sim, BACK).await, 0);
    assert!(!sim.snapshot(DIRECT).await.unwrap().thumb_diverted);
}

#[tokio::test]
async fn gesture_directions_and_click() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    let gestures = json!({
        "type": "gestures",
        "up": keys(&["KEY_LEFTMETA", "KEY_UP"]),
        "down": keys(&["KEY_LEFTMETA", "KEY_DOWN"]),
        "left": keys(&["KEY_LEFTMETA", "KEY_LEFT"]),
        "right": keys(&["KEY_LEFTMETA", "KEY_RIGHT"]),
        "click": keys(&["KEY_LEFTMETA"]),
        "thresholdMM": 5
    });
    h.bind(&id, "gesture", gestures).await;

    // Hold, move 8 mm up in steps, release: one "up".
    sim.press(DIRECT, &[GESTURE]);
    sim.motion(DIRECT, 0, -1); // stale first report, ignored by design
    for _ in 0..8 {
        sim.motion(DIRECT, 0, mm(-1.0));
    }
    sim.release_all(DIRECT);
    assert_eq!(h.input().await, tap(&[K::KEY_LEFTMETA, K::KEY_UP]));

    // Press and release without moving: click.
    sim.press(DIRECT, &[GESTURE]);
    sim.release_all(DIRECT);
    assert_eq!(h.input().await, tap(&[K::KEY_LEFTMETA]));

    // Diagonal, mostly right.
    sim.press(DIRECT, &[GESTURE]);
    sim.motion(DIRECT, 0, 0);
    sim.motion(DIRECT, mm(7.0), mm(2.0));
    sim.release_all(DIRECT);
    assert_eq!(h.input().await, tap(&[K::KEY_LEFTMETA, K::KEY_RIGHT]));
}

#[tokio::test]
async fn gestures_leave_the_click_to_the_button() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    h.bind(&id, "back", json!({ "type": "gestures", "click": { "type": "default" } })).await;
    sim.press(DIRECT, &[BACK]);
    sim.release_all(DIRECT);
    assert_eq!(h.input().await, tap(&[K::BTN_SIDE]));
}

#[tokio::test]
async fn pan_gesture_scrolls() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    h.bind(&id, "gesture", json!({ "type": "gestures", "mode": "pan" })).await;
    sim.press(DIRECT, &[GESTURE]);
    sim.motion(DIRECT, 0, 0);
    for _ in 0..6 {
        sim.motion(DIRECT, 0, mm(1.0)); // move down: scroll down
    }
    sim.release_all(DIRECT);
    let input = h.input().await;
    assert!((-250..=-230).contains(&scrolled(&input).0), "{input:?}");
    assert!(!input.iter().any(|r| matches!(r, Recorded::Key(..))), "pan must not click: {input:?}");
}

#[tokio::test]
async fn zoom_pinches_with_the_thumbwheel_and_gestures() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    let pinched = |input: &[Recorded]| -> f64 {
        input.iter().map(|r| if let Recorded::Pinch(f) = r { *f } else { 1.0 }).product()
    };

    h.set(&id, "/bindings/thumbwheel", json!({ "type": "zoom" })).await;
    assert!(sim.snapshot(DIRECT).await.unwrap().thumb_diverted);
    // A third of a turn to the right (40 units, default direction -1) doubles the zoom.
    sim.send(SimCommand::Thumbwheel { slot: DIRECT, rotation: -40, status: 1, flags: 0 });
    sim.send(SimCommand::Thumbwheel { slot: DIRECT, rotation: 0, status: 3, flags: 0 });
    let input = h.input().await;
    assert!((pinched(&input) - 2.0).abs() < 1e-3, "{input:?}");
    assert_eq!(input.last(), Some(&Recorded::PinchEnd));

    h.bind(&id, "gesture", json!({ "type": "gestures", "mode": "zoom" })).await;
    sim.press(DIRECT, &[GESTURE]);
    sim.motion(DIRECT, 0, 0);
    for _ in 0..6 {
        sim.motion(DIRECT, 0, mm(5.0)); // 30 mm down halves the zoom
    }
    sim.release_all(DIRECT);
    let input = h.input().await;
    assert!((pinched(&input) - 0.5).abs() < 0.01, "{input:?}");
    assert_eq!(input.last(), Some(&Recorded::PinchEnd));
    assert!(!input.iter().any(|r| matches!(r, Recorded::Key(..))), "zoom must not click: {input:?}");
}

#[tokio::test]
async fn remapped_button_holds_keys() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    h.bind(&id, "back", keys(&["KEY_LEFTCTRL", "KEY_Z"])).await;
    assert_eq!(reporting(&sim, BACK).await, 0x01);
    sim.press(DIRECT, &[BACK]);
    assert_eq!(h.input().await, vec![Recorded::Key(K::KEY_LEFTCTRL, true), Recorded::Key(K::KEY_Z, true)]);
    sim.release_all(DIRECT);
    assert_eq!(h.input().await, vec![Recorded::Key(K::KEY_Z, false), Recorded::Key(K::KEY_LEFTCTRL, false)]);

    // A mouse button is held as well, whichever way it is written.
    for click in [json!({ "type": "mouse", "button": "middle" }), json!({ "type": "builtin", "id": "middle-click" })] {
        h.bind(&id, "back", click).await;
        sim.press(DIRECT, &[BACK]);
        assert_eq!(h.input().await, vec![Recorded::Key(K::BTN_MIDDLE, true)]);
        sim.release_all(DIRECT);
        assert_eq!(h.input().await, vec![Recorded::Key(K::BTN_MIDDLE, false)]);
    }

    // Back to default: no longer diverted.
    h.bind(&id, "back", Value::Null).await;
    assert_eq!(reporting(&sim, BACK).await, 0);
}

#[tokio::test]
async fn thumbwheel_actions_and_scroll_speed() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    let steps = json!({
        "type": "actions",
        "left": { "type": "builtin", "id": "volume-down" },
        "right": { "type": "builtin", "id": "volume-up" },
        "stepDegrees": 30
    });
    h.set(&id, "/bindings/thumbwheel", steps).await;
    assert!(sim.snapshot(DIRECT).await.unwrap().thumb_diverted);
    // 30 degrees is 10 diverted units; the MX Master's default direction is -1.
    sim.send(SimCommand::Thumbwheel { slot: DIRECT, rotation: -25, status: 1, flags: 0 });
    assert_eq!(h.input().await, [tap(&[K::KEY_VOLUMEUP]), tap(&[K::KEY_VOLUMEUP])].concat());
    sim.send(SimCommand::Thumbwheel { slot: DIRECT, rotation: 20, status: 1, flags: 0 });
    assert_eq!(h.input().await, [tap(&[K::KEY_VOLUMEDOWN]), tap(&[K::KEY_VOLUMEDOWN])].concat());

    // Inverted scrolling at double speed.
    h.set(&id, "/settings/thumbwheelInvert", json!(true)).await;
    h.set(&id, "/bindings/thumbwheel", json!({ "type": "scroll", "speed": 2 })).await;
    let state = sim.snapshot(DIRECT).await.unwrap();
    assert!(state.thumb_diverted && !state.thumb_inverted, "inverted in software while diverted");
    sim.send(SimCommand::Thumbwheel { slot: DIRECT, rotation: -10, status: 1, flags: 0 });
    // 10 units = 1.5 native notches = 180 units, doubled and inverted.
    assert_eq!(scrolled(&h.input().await).1, -360);

    // Native again: the inversion moves into the device.
    h.set(&id, "/bindings/thumbwheel", json!({ "type": "native" })).await;
    let state = sim.snapshot(DIRECT).await.unwrap();
    assert!(!state.thumb_diverted && state.thumb_inverted);
}

#[tokio::test]
async fn application_profiles_switch_bindings() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    let profile = json!({ "id": "p1", "name": "Firefox", "apps": ["Firefox"], "enabled": true, "dpi": 2000,
        "bindings": { "buttons": { "back": keys(&["KEY_LEFTCTRL", "KEY_W"]) } } });
    h.set(&id, "/settings/dpi", json!(1200)).await;
    h.set(&id, "/profiles", json!([profile])).await;
    // Not focused yet: back is native, not diverted.
    assert_eq!(reporting(&sim, BACK).await, 0);

    h.app.send_replace(ActiveApp::new("org.mozilla.firefox", ""));
    h.settle().await;
    let active = h.shared.registry.snapshot(&id).unwrap().active_profile.clone();
    assert_eq!(active.as_deref(), Some("p1"));
    assert_eq!(reporting(&sim, BACK).await, 0x01);
    assert_eq!(sim.snapshot(DIRECT).await.unwrap().dpi, 2000);
    sim.press(DIRECT, &[BACK]);
    sim.release_all(DIRECT);
    assert_eq!(h.input().await, tap(&[K::KEY_LEFTCTRL, K::KEY_W]));

    // Another application: the default bindings return.
    h.app.send_replace(ActiveApp::new("org.kde.dolphin", ""));
    h.settle().await;
    assert_eq!(h.shared.registry.snapshot(&id).unwrap().active_profile, None);
    assert_eq!(reporting(&sim, BACK).await, 0);
    assert_eq!(sim.snapshot(DIRECT).await.unwrap().dpi, 1200);
}

#[tokio::test]
async fn profile_change_waits_for_release() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    // In the editor the gesture button keeps its native behaviour.
    let profile = json!({ "id": "p1", "name": "Editor", "apps": ["editor"], "enabled": true,
        "bindings": { "buttons": { "gesture": { "type": "default" } } } });
    h.set(&id, "/profiles", json!([profile])).await;
    h.bind(&id, "gesture", json!({ "type": "gestures", "up": keys(&["KEY_F1"]), "thresholdMM": 5 })).await;
    // A gesture switches focus to the "editor" application while the button is held...
    sim.press(DIRECT, &[GESTURE]);
    sim.motion(DIRECT, 0, 0);
    sim.motion(DIRECT, 0, mm(-8.0));
    h.settle().await;
    h.app.send_replace(ActiveApp::new("editor", ""));
    h.settle().await;
    // ...the gesture button stays diverted until it is released, so the release is not lost.
    assert_eq!(reporting(&sim, GESTURE).await, 0x11);
    sim.release_all(DIRECT);
    assert_eq!(h.input().await, tap(&[K::KEY_F1]));
    h.settle().await;
    assert_eq!(reporting(&sim, GESTURE).await, 0);
}

#[tokio::test]
async fn settings_are_applied_and_restored_after_power_cycle() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    h.set(&id, "/settings", json!({ "dpi": 1234, "smartShift": false, "invertScroll": true })).await;
    let state = sim.snapshot(DIRECT).await.unwrap();
    assert_eq!(state.dpi, 1250, "snapped to the 50 DPI step");
    assert_eq!(state.auto_disengage, 255);
    assert_eq!(state.hires_mode & 0x04, 0x04);
    assert_eq!(h.shared.config.device(&id).settings.dpi, Some(1250));

    // Taken away again: as the mouse has it.
    h.set(&id, "/settings", json!({})).await;
    let state = sim.snapshot(DIRECT).await.unwrap();
    assert_eq!((state.dpi, state.hires_mode & 0x04), (1000, 0));
    assert_ne!(state.auto_disengage, 255);

    // The device forgets its diversions; the service puts them back.
    sim.send(SimCommand::PowerCycle { slot: DIRECT });
    for _ in 0..100 {
        if reporting(&sim, GESTURE).await == 0x11 {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("gesture diversion was not restored");
}

#[tokio::test]
async fn dpi_cycle_from_a_button() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    h.set(&id, "/settings", json!({ "dpiPresets": [800, 1600, 3200], "dpi": 800 })).await;
    h.bind(&id, "mode-shift", json!({ "type": "builtin", "id": "dpi-cycle" })).await;
    for expected in [1600, 3200, 800] {
        sim.press(DIRECT, &[MODE_SHIFT]);
        sim.release_all(DIRECT);
        h.settle().await;
        assert_eq!(sim.snapshot(DIRECT).await.unwrap().dpi, expected);
        assert_eq!(h.shared.config.device(&id).settings.dpi, Some(expected));
    }
    // In a macro as well.
    let steps = json!([{ "step": "builtin", "id": "dpi-cycle" }, { "step": "delay", "ms": 1 }, { "step": "builtin", "id": "dpi-cycle" }]);
    h.bind(&id, "mode-shift", json!({ "type": "macro", "steps": steps })).await;
    sim.press(DIRECT, &[MODE_SHIFT]);
    sim.release_all(DIRECT);
    h.settle().await;
    assert_eq!(sim.snapshot(DIRECT).await.unwrap().dpi, 3200);
}

#[tokio::test]
async fn precision_mode_while_held() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    h.bind(&id, "forward", json!({ "type": "shift-dpi", "dpi": 400 })).await;
    sim.press(DIRECT, &[FORWARD]);
    h.settle().await;
    assert_eq!(sim.snapshot(DIRECT).await.unwrap().dpi, 400);
    sim.release_all(DIRECT);
    h.settle().await;
    assert_eq!(sim.snapshot(DIRECT).await.unwrap().dpi, 1000);

    // The service stops while it is held: the mouse isn't left slow.
    sim.press(DIRECT, &[FORWARD]);
    h.settle().await;
    stop(&h, &id).await;
    assert_eq!(sim.snapshot(DIRECT).await.unwrap().dpi, 1000);
}

#[tokio::test]
async fn receiver_devices_reconnect() {
    let h = Harness::new();
    let sim = h.sim(Topology::Receiver { kind: ReceiverKind::Bolt, devices: vec![DeviceSpec::mx_master_4()] });
    let dev = h.device("MX Master 4").await;
    assert_eq!(dev.connection.transport, Transport::Receiver);
    assert_eq!(dev.connection.receiver_name.as_deref(), Some("Bolt Receiver"));
    assert!(dev.capabilities.haptics && dev.capabilities.smart_shift_torque);
    assert_eq!(sim.snapshot(1).await.unwrap().reporting.get(&GESTURE), Some(&0x11));

    // Asleep: offline, diversions lost. Awake: everything is applied again.
    sim.send(SimCommand::Online { slot: 1, online: false });
    h.eventually(|| h.shared.registry.snapshot(&dev.id).filter(|s| !s.online).map(|_| ())).await.expect("went offline");
    assert!(sim.snapshot(1).await.unwrap().reporting.is_empty());
    // What is set meanwhile counts as soon as it is back.
    h.set(&dev.id, "/settings/dpi", json!(2000)).await;
    sim.send(SimCommand::Online { slot: 1, online: true });
    h.device("MX Master 4").await;
    h.settle().await;
    let state = sim.snapshot(1).await.unwrap();
    assert_eq!((state.reporting.get(&GESTURE), state.dpi), (Some(&0x11), 2000));

    // The mouse taps the hand, by the names that it says it knows.
    let tap = dev.capabilities.waveforms.iter().find(|w| *w == "subtle").unwrap();
    h.say(json!({ "cmd": "play-haptic", "device": dev.id, "name": tap })).await;
    assert_eq!(sim.snapshot(1).await.unwrap().haptics_played, vec![4]);
    assert!(!h.ask(json!({ "cmd": "play-haptic", "device": dev.id, "name": "earthquake" })).await.ok);
}

#[tokio::test]
async fn presses_of_native_controls_are_reported_while_monitoring() {
    let mut h = Harness::new();
    let (sim, _) = h.master().await;
    h.monitor(true);
    h.settle().await;
    // Back keeps its native function, but its presses are reported.
    assert_eq!(reporting(&sim, BACK).await, 0x100);
    h.presses();
    sim.press(DIRECT, &[BACK]);
    sim.release_all(DIRECT);
    h.settle().await;
    assert_eq!(h.presses(), vec![("back".to_string(), true), ("back".to_string(), false)]);
    assert!(h.input().await.is_empty(), "native controls must not trigger actions");

    // Monitoring off: analytics are turned off again.
    h.monitor(false);
    h.settle().await;
    assert_eq!(reporting(&sim, BACK).await, 0);
}

#[tokio::test]
async fn devices_are_released_while_another_user_is_active() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    h.bind(&id, "back", keys(&["KEY_F1"])).await;
    h.bind(&id, "forward", keys(&["KEY_F2"])).await;
    assert_eq!(reporting(&sim, BACK).await, 0x01);

    // Another user switches in: what is held is let go, everything goes back to native, and presses do nothing.
    sim.press(DIRECT, &[FORWARD]);
    assert_eq!(h.input().await, vec![Recorded::Key(K::KEY_F2, true)]);
    h.present.send_replace(false);
    assert_eq!(h.input().await, vec![Recorded::Key(K::KEY_F2, false)]);
    let state = sim.snapshot(DIRECT).await.unwrap();
    assert!(state.reporting.values().all(|f| *f == 0), "{:?}", state.reporting);
    sim.press(DIRECT, &[GESTURE]);
    sim.release_all(DIRECT);
    assert!(h.input().await.is_empty());

    // Back at the seat: the configuration is applied again.
    h.present.send_replace(true);
    h.settle().await;
    assert_eq!((reporting(&sim, BACK).await, reporting(&sim, GESTURE).await), (0x01, 0x11));
    sim.press(DIRECT, &[BACK]);
    sim.release_all(DIRECT);
    assert_eq!(h.input().await, tap(&[K::KEY_F1]));
}

#[tokio::test]
async fn paused_every_mouse_is_as_it_came() {
    let mut h = Harness::new();
    let (sim, id) = h.master().await;
    h.bind(&id, "back", keys(&["KEY_F1"])).await;
    h.set(&id, "/bindings/thumbwheel", json!({ "type": "zoom" })).await;
    h.say(json!({ "cmd": "set-general", "general": { "paused": true } })).await;
    let state = sim.snapshot(DIRECT).await.unwrap();
    assert!(state.reporting.values().all(|f| *f == 0) && !state.thumb_diverted, "{:?}", state.reporting);
    // The rest of what is set in general is still there, and the window still sees what the hand does.
    assert_eq!(h.shared.config.general().low_battery_percent, 15);
    h.monitor(true);
    h.settle().await;
    h.presses();
    sim.press(DIRECT, &[BACK]);
    sim.release_all(DIRECT);
    assert!(h.input().await.is_empty());
    assert_eq!(h.presses(), vec![("back".to_string(), true), ("back".to_string(), false)]);
    h.monitor(false);

    h.say(json!({ "cmd": "set-general", "general": { "paused": false } })).await;
    assert_eq!(reporting(&sim, BACK).await, 0x01);
    assert!(sim.snapshot(DIRECT).await.unwrap().thumb_diverted);
}

#[tokio::test]
async fn unresponsive_device_is_retried() {
    let h = Harness::new();
    let mut spec = DeviceSpec::mx_master_3s();
    spec.start_offline = true;
    let sim = h.sim(Topology::Direct(spec));
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert!(h.shared.registry.snapshots().is_empty());
    // It starts answering; the next retry picks it up without any notification.
    sim.send(SimCommand::Online { slot: DIRECT, online: true });
    assert!(h.device("MX Master 3S").await.online);
    assert_eq!(reporting(&sim, GESTURE).await, 0x11);
}

async fn stop(h: &Harness, id: &str) {
    let mailbox = h.shared.registry.mailbox(id).unwrap();
    let (tx, rx) = tokio::sync::oneshot::channel();
    mailbox.send(DeviceMsg::Stop(tx)).unwrap();
    tokio::time::timeout(Duration::from_secs(2), rx).await.unwrap().unwrap();
}

#[tokio::test]
async fn stopping_restores_native_behaviour() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    h.bind(&id, "back", json!({ "type": "builtin", "id": "copy" })).await;
    h.set(&id, "/bindings/thumbwheel", json!({ "type": "scroll", "speed": 1.5 })).await;
    stop(&h, &id).await;
    let state = sim.snapshot(DIRECT).await.unwrap();
    assert!(state.reporting.values().all(|f| *f == 0), "{:?}", state.reporting);
    assert!(!state.thumb_diverted);
}

#[tokio::test]
async fn resync_undoes_changes_made_by_other_programs() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    h.bind(&id, "back", json!({ "type": "builtin", "id": "copy" })).await;
    assert_eq!(reporting(&sim, BACK).await, 0x01);
    sim.send(SimCommand::Reset { slot: DIRECT });
    h.settle().await;
    assert_eq!(reporting(&sim, BACK).await, 0);
    h.shared.tell_all(|| DeviceMsg::Resync);
    h.settle().await;
    assert_eq!(reporting(&sim, BACK).await, 0x01);
}

#[tokio::test]
async fn thumbwheel_lights_up_while_monitoring() {
    let mut h = Harness::new();
    let (sim, _) = h.master().await;
    assert!(!sim.snapshot(DIRECT).await.unwrap().thumb_diverted);
    h.monitor(true);
    h.settle().await;
    // Diverted so turns can be seen, while still scrolling at native speed.
    assert!(sim.snapshot(DIRECT).await.unwrap().thumb_diverted);
    h.presses();
    sim.send(SimCommand::Thumbwheel { slot: DIRECT, rotation: -10, status: 1, flags: 0 });
    sim.send(SimCommand::Thumbwheel { slot: DIRECT, rotation: 0, status: 3, flags: 0 });
    assert_eq!(scrolled(&h.input().await), (0, 180));
    let on_off = vec![("thumbwheel".to_string(), true), ("thumbwheel".to_string(), false)];
    assert_eq!(h.presses(), on_off);

    // Without a stop report the light goes out by itself.
    sim.send(SimCommand::Thumbwheel { slot: DIRECT, rotation: -10, status: 2, flags: 0 });
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(h.presses(), on_off);

    // Not watched any more: the wheel is native again.
    h.monitor(false);
    h.settle().await;
    assert!(!sim.snapshot(DIRECT).await.unwrap().thumb_diverted);
}

#[tokio::test]
async fn a_mouse_is_reset_and_forgotten() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    h.set(&id, "/title", json!("Desk")).await;
    h.set(&id, "/settings/dpi", json!(3200)).await;
    h.bind(&id, "back", keys(&["KEY_F1"])).await;
    h.bind(&id, "gesture", Value::Null).await;
    h.say(json!({ "cmd": "reset-device", "device": id })).await;
    let config = h.shared.config.device(&id);
    assert_eq!((config.title.as_deref(), config.settings.dpi), (Some("Desk"), None));
    assert_eq!(config.bindings.buttons.keys().collect::<Vec<_>>(), ["gesture"]);
    assert_eq!((reporting(&sim, BACK).await, reporting(&sim, GESTURE).await), (0, 0x11));
    assert_eq!(sim.snapshot(DIRECT).await.unwrap().dpi, 1000);

    // Only one that isn't connected can be forgotten, and what the window still says about it then doesn't count.
    let forget = json!({ "cmd": "forget-device", "device": id });
    assert!(!h.ask(forget.clone()).await.ok);
    stop(&h, &id).await;
    h.settle().await;
    let state = h.ask(json!({ "cmd": "state" })).await.state.unwrap();
    assert!(!state.devices[0].online && state.config.devices.contains_key(&id));
    h.say(forget).await;
    let state = h.ask(json!({ "cmd": "state" })).await.state.unwrap();
    assert!(state.devices.is_empty() && state.config.devices.is_empty());
    let late = json!({ "cmd": "set-device-config", "device": id, "deviceConfig": { "title": "Ghost" } });
    assert!(!h.ask(late).await.ok && !h.shared.config.has_device(&id));
}

#[tokio::test]
async fn settings_are_brought_in_whole() {
    let h = Harness::new();
    let (sim, id) = h.master().await;
    h.bind(&id, "forward", keys(&["KEY_F2"])).await;
    let mut config = h.shared.config.get();
    let mouse = config.devices.get_mut(&id).unwrap();
    mouse.settings.dpi = Some(2000);
    mouse.bindings.buttons.remove("forward");
    mouse.bindings.buttons.insert("back".into(), crate::actions::Action::builtin("copy"));
    for text in [serde_json::to_string(&config).unwrap(), toml::to_string_pretty(&config).unwrap()] {
        h.say(json!({ "cmd": "set-config", "name": text })).await;
        assert_eq!((reporting(&sim, BACK).await, reporting(&sim, FORWARD).await), (0x01, 0));
        assert_eq!(sim.snapshot(DIRECT).await.unwrap().dpi, 2000);
    }
    let reply = h.ask(json!({ "cmd": "set-config", "name": "not settings" })).await;
    assert!(!reply.ok && reply.error.is_some());
    assert_eq!(h.shared.config.device(&id).settings.dpi, Some(2000));
}

#[tokio::test]
async fn another_program_is_asked_to_quit() {
    let h = Harness::new();
    let mut solaar = std::process::Command::new("sleep").arg0("/usr/bin/solaar").arg("30").spawn().unwrap();
    h.eventually(|| conflicts::running().into_iter().find(|c| c.id == "solaar")).await.expect("it is seen");
    // Whoever runs these tests may have a real one, which goes on.
    let ours = Conflict { id: "solaar", name: "Solaar", pid: solaar.id() as i32 };
    *h.shared.conflicts.lock() = vec![ours];
    h.say(json!({ "cmd": "quit-conflict", "name": "solaar" })).await;
    assert_eq!(solaar.wait().unwrap().signal(), Some(libc::SIGTERM));
}
