//! Mice that speak no language of their own, and what others have in common with them: heard through event nodes that
//! aren't there.

use evdev::{EventType, KeyCode, RelativeAxisCode as Rel};
use hidpp::sim::{DeviceSpec, Topology};
use tokio::sync::mpsc;

use super::*;
use crate::devices::ear::Puppet;
use crate::devices::mice::{self, Change, Facts, MouseNode};

const KEY: EventType = EventType::KEY;
const REL: EventType = EventType::RELATIVE;

struct Mice {
    h: Harness,
    tx: mpsc::UnboundedSender<Change>,
}

impl Mice {
    fn new() -> Mice {
        let h = Harness::new();
        let (tx, rx) = mpsc::unbounded_channel();
        tokio::spawn(mice::follow(h.shared.clone(), rx));
        Mice { h, tx }
    }

    fn plug_in(&self, node: MouseNode) {
        assert!(self.tx.send(Change::Here(node)).is_ok());
    }

    /// An ordinary mouse with five buttons.
    async fn office(&self) -> (MouseNode, Puppet, String) {
        let facts = Facts {
            vendor: 0x413C,
            product: 0x301A,
            name: "Dell MS116 USB Optical Mouse".into(),
            maker: Some("Dell".into()),
            ..Default::default()
        };
        let (node, puppet) = MouseNode::puppet(facts, 5);
        self.plug_in(node.clone());
        (node, puppet, self.h.device("Dell MS116 USB Optical Mouse").await.id)
    }
}

fn moves() -> Value {
    json!({ "type": "gestures", "up": keys(&["KEY_F1"]), "click": { "type": "default" }, "thresholdMM": 5 })
}

#[tokio::test]
async fn an_ordinary_mouse_is_there() {
    let mice = Mice::new();
    let (_, puppet, id) = mice.office().await;
    let state = serde_json::to_value(mice.h.ask(json!({ "cmd": "state" })).await.state.unwrap()).unwrap();
    let mouse = &state["devices"][0];
    assert_eq!((id.as_str(), &mouse["plain"], &mouse["maker"]), ("plain-413c-301a", &json!(true), &json!("Dell")));
    let named = ["right", "middle", "back", "forward"];
    let controls: Vec<&str> =
        mouse["controls"].as_array().unwrap().iter().map(|c| c["key"].as_str().unwrap()).collect();
    assert_eq!(controls, named);
    // Nothing is set for it at first: it stays as it came.
    assert_eq!(state["config"]["devices"][&id]["bindings"]["buttons"], json!({}));
    puppet.moves(3, 4);
    puppet.button(KeyCode::BTN_RIGHT, true);
    assert_eq!(puppet.seen().len(), 3);
}

#[tokio::test]
async fn holding_the_right_button_and_moving() {
    let mut mice = Mice::new();
    let (_, puppet, id) = mice.office().await;
    let h = &mut mice.h;
    h.bind(&id, "right", moves()).await;
    puppet.seen();
    h.presses();

    // Moved: that is the gesture, and the desktop has seen neither the button nor the way.
    puppet.button(KeyCode::BTN_RIGHT, true);
    for _ in 0..8 {
        puppet.moves(0, mm(-1.0).into());
    }
    puppet.button(KeyCode::BTN_RIGHT, false);
    assert_eq!(h.input().await, tap(&[K::KEY_F1]));
    assert_eq!(puppet.seen(), []);
    assert_eq!(h.presses(), [("right".to_string(), true), ("right".to_string(), false)]);

    // Not moved: it is a right click like any other, of this mouse.
    puppet.button(KeyCode::BTN_RIGHT, true);
    puppet.button(KeyCode::BTN_RIGHT, false);
    assert!(h.input().await.is_empty());
    assert_eq!(puppet.seen(), [(KEY, K::BTN_RIGHT.0, 1), (KEY, K::BTN_RIGHT.0, 0)]);

    // Everything else goes on.
    puppet.button(KeyCode::BTN_LEFT, true);
    puppet.moves(5, 0);
    assert_eq!(puppet.seen(), [(KEY, K::BTN_LEFT.0, 1), (REL, Rel::REL_X.0, 5)]);
}

#[tokio::test]
async fn only_while_an_app_is_in_front() {
    let mice = Mice::new();
    let (_, puppet, id) = mice.office().await;
    let profile = json!({ "id": "p", "name": "Firefox", "apps": ["firefox"], "enabled": true,
        "bindings": { "buttons": { "back": keys(&["KEY_LEFTCTRL", "KEY_W"]) } } });
    mice.h.set(&id, "/profiles", json!([profile])).await;
    puppet.seen();
    let press = async || {
        puppet.button(KeyCode::BTN_SIDE, true);
        puppet.button(KeyCode::BTN_SIDE, false);
        (mice.h.input().await.len(), puppet.seen().len())
    };
    assert_eq!(press().await, (0, 2));
    mice.h.app.send_replace(ActiveApp::new("firefox", ""));
    mice.h.settle().await;
    assert_eq!(press().await, (4, 0));
    mice.h.say(json!({ "cmd": "set-general", "general": { "paused": true } })).await;
    assert_eq!(press().await, (0, 2));
}

#[tokio::test]
async fn more_buttons_are_found_when_they_are_pressed() {
    let mice = Mice::new();
    let (node, puppet, id) = mice.office().await;
    let found = || {
        let mouse = mice.h.shared.registry.snapshot(&id).unwrap();
        mouse.controls.iter().skip(4).map(|c| c.key.clone()).collect::<Vec<_>>()
    };
    assert!(found().is_empty());
    for code in [0x116, 0x115, 0x116] {
        puppet.button(KeyCode(code), true);
        puppet.button(KeyCode(code), false);
    }
    mice.h.settle().await;
    assert_eq!(found(), ["button-6", "button-7"]);
    // It is known the next time as well, and works like the others.
    let _ = mice.tx.send(Change::Gone(node.path.clone()));
    mice.h.eventually(|| (!mice.h.shared.registry.snapshot(&id)?.online).then_some(())).await.expect("has gone");
    mice.plug_in(node);
    mice.h.device("Dell MS116 USB Optical Mouse").await;
    assert_eq!(found(), ["button-6", "button-7"]);
    mice.h.bind(&id, "button-6", keys(&["KEY_F6"])).await;
    puppet.button(KeyCode(0x115), true);
    assert_eq!(mice.h.input().await, [Recorded::Key(K::KEY_F6, true)]);
}

#[tokio::test]
async fn unplugged_while_something_is_held() {
    let mice = Mice::new();
    let (node, puppet, id) = mice.office().await;
    mice.h.bind(&id, "forward", keys(&["KEY_LEFTSHIFT"])).await;
    puppet.button(KeyCode::BTN_EXTRA, true);
    puppet.button(KeyCode::BTN_LEFT, true);
    assert_eq!(mice.h.input().await, [Recorded::Key(K::KEY_LEFTSHIFT, true)]);
    puppet.seen();
    let _ = mice.tx.send(Change::Gone(node.path));
    mice.h.eventually(|| (!mice.h.shared.registry.snapshot(&id)?.online).then_some(())).await.expect("has gone");
    assert_eq!(mice.h.input().await, [Recorded::Key(K::KEY_LEFTSHIFT, false)]);
    assert_eq!(puppet.seen()[0], (KEY, K::BTN_LEFT.0, 0));
}

#[tokio::test]
async fn nothing_is_heard_while_another_user_is_there() {
    let mut mice = Mice::new();
    let (_, puppet, id) = mice.office().await;
    let h = &mut mice.h;
    h.bind(&id, "forward", keys(&["KEY_LEFTSHIFT"])).await;
    puppet.button(KeyCode::BTN_EXTRA, true);
    h.settle().await;
    h.present.send_replace(false);
    assert_eq!(h.input().await, [Recorded::Key(K::KEY_LEFTSHIFT, true), Recorded::Key(K::KEY_LEFTSHIFT, false)]);
    h.presses();
    puppet.button(KeyCode::BTN_EXTRA, false);
    puppet.button(KeyCode::BTN_EXTRA, true);
    puppet.button(KeyCode::BTN_EXTRA, false);
    assert!(h.input().await.is_empty() && h.presses().is_empty());
    assert!(h.shared.registry.snapshot(&id).unwrap().online);
    h.present.send_replace(true);
    tokio::time::sleep(Duration::from_millis(300)).await;
    puppet.button(KeyCode::BTN_EXTRA, true);
    assert_eq!(h.input().await, [Recorded::Key(K::KEY_LEFTSHIFT, true)]);
}

#[tokio::test]
async fn speeds() {
    let mice = Mice::new();
    let (_, puppet, id) = mice.office().await;
    mice.h.set(&id, "/settings", json!({ "pointerSpeed": 0.5, "scrollSpeed": 2, "invertScroll": true })).await;
    puppet.seen();
    puppet.moves(4, -2);
    puppet.does(&[(REL, Rel::REL_WHEEL.0, 1)]);
    assert_eq!(puppet.seen(), [(REL, Rel::REL_X.0, 2), (REL, Rel::REL_Y.0, -1), (REL, Rel::REL_WHEEL.0, -2)]);
    // From a button.
    mice.h.say(json!({ "cmd": "run-action", "action": { "type": "builtin", "id": "scroll-direction-toggle" } })).await;
    assert_eq!(mice.h.shared.config.device(&id).settings.invert_scroll, Some(false));
    puppet.seen();
    puppet.does(&[(REL, Rel::REL_WHEEL.0, 1)]);
    assert_eq!(puppet.seen()[0], (REL, Rel::REL_WHEEL.0, 2));
}

#[tokio::test]
async fn one_that_may_not_be_a_mouse_has_to_say_something_first() {
    let mice = Mice::new();
    let facts = Facts { name: "PS/2 Generic Mouse".into(), ..Default::default() };
    let (mut node, puppet) = MouseNode::puppet(facts, 3);
    node.doubtful = true;
    mice.plug_in(node);
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(mice.h.shared.registry.snapshots().is_empty() && mice.h.shared.config.get().devices.is_empty());
    puppet.button(KeyCode::BTN_LEFT, true);
    assert_eq!(mice.h.device("PS/2 Generic Mouse").await.controls.len(), 2);
}

#[tokio::test]
async fn two_of_the_same_kind() {
    let mice = Mice::new();
    let (node, ..) = mice.office().await;
    let (mut second, _) = MouseNode::puppet(node.facts.clone(), 3);
    (second.place, second.path) = ("/puppet/z".into(), "/puppet/z/event".into());
    mice.plug_in(second);
    tokio::time::sleep(Duration::from_millis(300)).await;
    let ids: Vec<String> = mice.h.shared.registry.snapshots().iter().map(|d| d.id.clone()).collect();
    assert_eq!(ids, ["plain-413c-301a", "plain-413c-301a-2"]);
}

/// The event node of a simulated mouse that speaks HID++ over Bluetooth.
fn beside(spec: &DeviceSpec) -> (MouseNode, Puppet) {
    let facts = Facts { vendor: 0x046D, name: format!("Logitech {}", spec.name), ..Default::default() };
    let (mut node, puppet) = MouseNode::puppet(facts, 5);
    node.place = format!("/sim/{}", spec.name.to_lowercase().replace(' ', "-")).into();
    (node, puppet)
}

#[tokio::test]
async fn a_mouse_that_speaks_both_languages() {
    let mut mice = Mice::new();
    let (node, puppet) = beside(&DeviceSpec::mx_master_3s());
    // Its node is there first, and it has to be asked whether it speaks HID++.
    mice.plug_in(node.clone());
    let sim = mice.h.sim(Topology::Direct(DeviceSpec::mx_master_3s()));
    let dev = mice.h.device("MX Master 3S").await;
    mice.h
        .eventually(|| mice.h.shared.registry.snapshot(&dev.id)?.controls.iter().find(|c| c.key == "right").cloned())
        .await
        .expect("the right button is heard through its node");
    let state = mice.h.shared.registry.snapshots();
    assert_eq!(state.len(), 1, "it isn't there twice");
    assert_eq!(state[0].controls.iter().filter(|c| c.key == "back").count(), 1);
    assert!(state[0].capabilities.scroll_speed && !state[0].capabilities.pointer_speed);

    mice.h.bind(&dev.id, "right", moves()).await;
    mice.h.set(&dev.id, "/settings/scrollSpeed", json!(2)).await;
    puppet.seen();
    puppet.button(KeyCode::BTN_RIGHT, true);
    puppet.moves(0, mm(-8.0).into());
    puppet.button(KeyCode::BTN_RIGHT, false);
    assert_eq!(mice.h.input().await, tap(&[K::KEY_F1]));
    puppet.seen();
    puppet.does(&[(REL, Rel::REL_WHEEL.0, 1)]);
    assert_eq!(puppet.seen()[0], (REL, Rel::REL_WHEEL.0, 2));

    // What the mouse can hand over itself stays with it, and each press is told once.
    mice.h.monitor(true);
    mice.h.settle().await;
    mice.h.presses();
    sim.press(DIRECT, &[BACK]);
    puppet.button(KeyCode::BTN_SIDE, true);
    mice.h.settle().await;
    assert_eq!(mice.h.presses(), [("back".to_string(), true)]);
}

#[tokio::test]
async fn one_of_logitech_that_knows_only_the_old_language() {
    let mice = Mice::new();
    let facts = Facts { vendor: 0x046D, product: 0xC077, name: "USB Optical Mouse".into(), ..Default::default() };
    mice.plug_in(MouseNode::puppet(facts, 3).0);
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert!(mice.h.shared.registry.snapshots().is_empty(), "it could still turn out to speak HID++");
    assert_eq!(mice.h.device("USB Optical Mouse").await.id, "plain-046d-c077");
}
