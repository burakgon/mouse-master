//! With the kernel: mice made through uinput, and what the desktop gets to see of them. They need access to
//! `/dev/uinput` and to the event nodes: `cargo test -p mouse-masterd -- --ignored`.

use std::os::fd::AsRawFd;
use std::path::PathBuf;
use std::sync::atomic::{AtomicI32, Ordering::Relaxed};
use std::time::Instant;

use evdev::uinput::VirtualDevice;
use evdev::{AttributeSet, BusType, Device, EventType, InputEvent, InputId, KeyCode, RelativeAxisCode as Rel};

use super::*;
use crate::devices::{kernel, mice};
use crate::input::{InputSink, POINTER_NAME, VirtualInput, WHEEL_UNIT};

/// The hand, and the mouse in it.
struct Hand {
    mouse: Option<VirtualDevice>,
    name: String,
    id: String,
}

impl Hand {
    /// Tests run at the same time, and every service sees all mice: each has one of its own.
    fn new(product: u16) -> Hand {
        let name = format!("Test Mouse {product:04x}");
        let keys: AttributeSet<KeyCode> = (0x110..0x118).map(KeyCode).collect();
        let axes =
            [Rel::REL_X, Rel::REL_Y, Rel::REL_WHEEL, Rel::REL_WHEEL_HI_RES, Rel::REL_HWHEEL, Rel::REL_HWHEEL_HI_RES];
        let mouse = VirtualDevice::builder()
            .unwrap()
            .name(&name)
            .input_id(InputId::new(BusType::BUS_USB, 0x1209, product, 0x111))
            .with_keys(&keys)
            .unwrap()
            .with_relative_axes(&axes.into_iter().collect::<AttributeSet<Rel>>())
            .unwrap()
            .build()
            .unwrap();
        Hand { mouse: Some(mouse), name, id: format!("plain-1209-{product:04x}") }
    }

    fn does(&mut self, events: &[(EventType, u16, i32)]) {
        let events: Vec<InputEvent> = events.iter().map(|e| InputEvent::new(e.0.0, e.1, e.2)).collect();
        self.mouse.as_mut().unwrap().emit(&events).unwrap();
    }

    fn button(&mut self, code: u16, pressed: bool) {
        self.does(&[(EventType::KEY, code, pressed as i32)]);
    }

    fn moves(&mut self, dx: i32, dy: i32) {
        self.does(&[(EventType::RELATIVE, Rel::REL_X.0, dx), (EventType::RELATIVE, Rel::REL_Y.0, dy)]);
    }

    /// The node of the mouse itself, or of its copy.
    fn node(&self, copy: bool) -> Option<PathBuf> {
        let is_it = |dev: &Device| {
            let phys = dev.physical_path().unwrap_or_default();
            dev.name() == Some(self.name.as_str()) && phys.starts_with(kernel::COPY_PHYS) == copy
        };
        evdev::enumerate().find(|(_, dev)| is_it(dev)).map(|(path, _)| path)
    }

    fn desktop(&self, copy: bool) -> Desktop {
        let dev = Device::open(self.node(copy).expect("a node")).unwrap();
        dev.set_nonblocking(true).unwrap();
        Desktop(dev)
    }

    /// Somebody else has it for themselves.
    fn is_taken(&self) -> bool {
        let mut dev = Device::open(self.node(false).unwrap()).unwrap();
        dev.grab().is_err()
    }
}

struct Desktop(Device);

impl Desktop {
    /// What it has seen since the last time.
    fn seen(&mut self) -> Vec<(u16, i32)> {
        let Ok(events) = self.0.fetch_events() else { return Vec::new() };
        events.filter(|e| e.event_type() != EventType::SYNCHRONIZATION).map(|e| (e.code(), e.value())).collect()
    }

    fn wait(&self) {
        let mut fd = libc::pollfd { fd: self.0.as_raw_fd(), events: libc::POLLIN, revents: 0 };
        assert_eq!(unsafe { libc::poll(&mut fd, 1, 1000) }, 1, "nothing came");
    }
}

async fn start(product: u16) -> (Harness, Hand) {
    let h = Harness::new();
    let mut hand = Hand::new(product);
    tokio::spawn(mice::run(h.shared.clone()));
    tokio::time::sleep(Duration::from_millis(500)).await;
    // It is made up, so it is only there once it has said something.
    assert!(h.shared.registry.snapshot(&hand.id).is_none());
    hand.button(K::BTN_LEFT.0, true);
    hand.button(K::BTN_LEFT.0, false);
    h.device(&hand.name.clone()).await;
    (h, hand)
}

async fn until_taken(h: &Harness, hand: &Hand, taken: bool) {
    if taken {
        h.eventually(|| hand.node(true)).await.expect("a copy");
        // Whoever looks has it for a moment, so it is only looked at once it should have happened.
        tokio::time::sleep(Duration::from_millis(700)).await;
    }
    h.eventually(|| (hand.is_taken() == taken).then_some(())).await.unwrap_or_else(|| panic!("taken over: {}", !taken));
}

const X: u16 = Rel::REL_X.0;
const Y: u16 = Rel::REL_Y.0;
const RIGHT: u16 = K::BTN_RIGHT.0;

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs /dev/uinput"]
async fn taken_over_and_given_back() {
    let (h, mut hand) = start(1).await;
    let mut itself = hand.desktop(false);
    hand.moves(1, 2);
    h.settle().await;
    assert_eq!(itself.seen(), [(X, 1), (Y, 2)]);
    assert!(!hand.is_taken() && hand.node(true).is_none(), "nothing is set, so it is left alone");

    // While a button is down it stays with the desktop.
    hand.button(K::BTN_LEFT.0, true);
    let gestures = json!({ "type": "gestures", "up": keys(&["KEY_F1"]), "click": { "type": "default" } });
    h.bind(&hand.id, "right", gestures).await;
    tokio::time::sleep(Duration::from_millis(800)).await;
    assert!(!hand.is_taken());
    hand.button(K::BTN_LEFT.0, false);
    until_taken(&h, &hand, true).await;
    itself.seen();
    let (one, other) = (Device::open(hand.node(false).unwrap()).unwrap(), hand.desktop(true));
    let looks = |d: &Device| {
        let keys: Vec<_> = d.supported_keys().unwrap().iter().collect();
        let axes: Vec<_> = d.supported_relative_axes().unwrap().iter().collect();
        (d.name().map(str::to_string), d.input_id(), keys, axes)
    };
    assert_eq!(looks(&one), looks(&other.0), "the desktop has the same settings for the copy");

    let mut copy = other;
    hand.moves(3, -4);
    hand.does(&[(EventType::RELATIVE, Rel::REL_WHEEL_HI_RES.0, 120), (EventType::RELATIVE, Rel::REL_WHEEL.0, 1)]);
    h.settle().await;
    assert_eq!(copy.seen(), [(X, 3), (Y, -4), (Rel::REL_WHEEL_HI_RES.0, 120), (Rel::REL_WHEEL.0, 1)]);
    // The gesture: neither the button nor the way is seen.
    hand.button(RIGHT, true);
    for _ in 0..10 {
        hand.moves(0, mm(-1.0).into());
    }
    hand.button(RIGHT, false);
    assert_eq!(h.input().await, tap(&[K::KEY_F1]));
    assert_eq!(copy.seen(), []);
    hand.button(RIGHT, true);
    hand.button(RIGHT, false);
    h.settle().await;
    assert_eq!(copy.seen(), [(RIGHT, 1), (RIGHT, 0)]);
    assert_eq!(itself.seen(), []);

    // Nothing is set any more: it is given back, and the copy goes a little later.
    h.bind(&hand.id, "right", Value::Null).await;
    until_taken(&h, &hand, false).await;
    hand.moves(5, 0);
    h.settle().await;
    assert_eq!(itself.seen(), [(X, 5)]);
    tokio::time::sleep(Duration::from_secs(4)).await;
    assert!(hand.node(true).is_none());
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs /dev/uinput"]
async fn pulled_out_while_held() {
    let (h, mut hand) = start(2).await;
    h.bind(&hand.id, "forward", keys(&["KEY_LEFTSHIFT"])).await;
    until_taken(&h, &hand, true).await;
    hand.button(K::BTN_EXTRA.0, true);
    hand.button(K::BTN_LEFT.0, true);
    assert_eq!(h.input().await, [Recorded::Key(K::KEY_LEFTSHIFT, true)]);
    hand.mouse = None;
    assert_eq!(h.input().await, [Recorded::Key(K::KEY_LEFTSHIFT, false)]);
    h.eventually(|| (!h.shared.registry.snapshot(&hand.id)?.online).then_some(())).await.expect("has gone");
    assert!(hand.node(true).is_none(), "its copy goes with it");
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs /dev/uinput"]
async fn stopped_or_away() {
    let (h, mut hand) = start(3).await;
    h.bind(&hand.id, "back", keys(&["KEY_F1"])).await;
    until_taken(&h, &hand, true).await;
    let mut copy = hand.desktop(true);
    hand.button(K::BTN_LEFT.0, true);
    h.settle().await;
    copy.seen();
    // Another user comes in the middle of a drag.
    h.present.send_replace(false);
    until_taken(&h, &hand, false).await;
    hand.button(K::BTN_LEFT.0, false);
    h.present.send_replace(true);
    until_taken(&h, &hand, true).await;
    stop(&h, &hand.id).await;
    assert!(!hand.is_taken(), "whoever is told that it has stopped can count on it");
}

#[tokio::test]
#[ignore = "needs /dev/uinput"]
async fn zooming_is_one_story() {
    let input = VirtualInput::new().unwrap();
    tokio::time::sleep(Duration::from_millis(300)).await;
    // Of all that there are, the newest one is ours.
    let pointer = evdev::enumerate().filter(|(_, d)| d.name() == Some(POINTER_NAME)).max_by_key(|(p, _)| {
        let node = p.file_name().unwrap().to_string_lossy().into_owned();
        node.trim_start_matches("event").parse::<u32>().unwrap()
    });
    let (_, dev) = pointer.unwrap();
    dev.set_nonblocking(true).unwrap();
    input.zoom(-WHEEL_UNIT);
    let ctrl = K::KEY_LEFTCTRL.0;
    let turned = [(Rel::REL_WHEEL_HI_RES.0, -120), (Rel::REL_WHEEL.0, -1)];
    assert_eq!(Desktop(dev).seen(), [&[(ctrl, 1)], &turned[..], &[(ctrl, 0)]].concat());
}

/// Sends as fast as the fastest mice do, and measures how long the way through the copy is.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs /dev/uinput"]
async fn as_fast_as_the_hand() {
    let (h, mut hand) = start(4).await;
    h.bind(&hand.id, "right", json!({ "type": "gestures" })).await;
    until_taken(&h, &hand, true).await;
    let mut copy = hand.desktop(true);
    let mut took: Vec<Duration> = (0..2000)
        .map(|i| {
            std::thread::sleep(Duration::from_micros(500));
            let sent = Instant::now();
            hand.moves(i + 1, 0);
            copy.wait();
            let took = sent.elapsed();
            assert_eq!(copy.seen(), [(X, i + 1)]);
            took
        })
        .collect();
    took.sort();
    println!(
        "through the copy: half within {:?}, 99% within {:?}, all within {:?}",
        took[1000], took[1980], took[1999]
    );
    assert!(took[1000] < Duration::from_millis(1), "half of them took longer than {:?}", took[1000]);

    // Eight thousand times a second, for a second: nothing gets lost. The kernel only keeps a few milliseconds of that, so
    // the hand waits where the computer has something else to do for longer.
    let come = Arc::new(AtomicI32::new(0));
    let reader = std::thread::spawn({
        let come = come.clone();
        move || {
            while come.load(Relaxed) < 8000 && Arc::strong_count(&come) > 1 {
                come.fetch_add(copy.seen().iter().filter(|e| e.0 == X).map(|e| e.1).sum(), Relaxed);
                std::thread::sleep(Duration::from_micros(200));
            }
        }
    });
    let start = Instant::now();
    for i in 0..8000 {
        while start.elapsed() < Duration::from_micros(125 * i as u64) || i - come.load(Relaxed) > 30 {
            assert!(start.elapsed() < Duration::from_secs(4), "{} of {i} have come", come.load(Relaxed));
            std::hint::spin_loop();
        }
        hand.moves(1, 0);
    }
    reader.join().unwrap();
    println!("8000 moves in {:?}", start.elapsed());
}
