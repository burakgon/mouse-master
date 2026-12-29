//! What the buttons of one mouse do, however it is heard: which bindings count while an app is in
//! front, which action is held, and which gesture is being drawn.

use std::collections::HashMap;
use std::sync::Arc;

use tracing::debug;

use super::{DaemonEvent, Mailbox, Shared};
use crate::actions::{Action, GestureMode, GestureSet};
use crate::config::{AppProfile, Bindings, DeviceConfig, General};
use crate::gestures::{GestureEvent, GestureTracker};
use crate::window::ActiveApp;

/// The profile that counts while `app` is in front, if any, and all bindings that count then.
pub fn in_effect<'a>(
    config: &'a DeviceConfig,
    general: &General,
    app: &ActiveApp,
) -> (Option<&'a AppProfile>, Bindings) {
    if general.paused {
        return (None, Bindings::default());
    }
    let profile = config.profiles.iter().find(|p| general.app_profiles && p.matches(app));
    match profile {
        Some(p) => (Some(p), config.bindings.overlay(&p.bindings)),
        None => (None, config.bindings.clone()),
    }
}

pub struct Hand {
    shared: Arc<Shared>,
    /// Where what the device itself has to do is sent.
    mailbox: Mailbox,
    pub device: String,
    held: HashMap<String, Action>,
    gesture: Option<(String, GestureTracker)>,
}

impl Hand {
    pub fn new(shared: Arc<Shared>, mailbox: Mailbox) -> Hand {
        Hand { shared, mailbox, device: String::new(), held: HashMap::new(), gesture: None }
    }

    fn button(&self, control: &str, pressed: bool) {
        self.shared.emit(DaemonEvent::Button { device: self.device.clone(), control: control.into(), pressed });
    }

    /// `skip_first`: the first motion after it is not to be trusted.
    pub fn press(&mut self, control: &str, action: Action, skip_first: bool) {
        self.button(control, true);
        match &action {
            Action::Gestures(set) => {
                let tracker = GestureTracker::new(set.clone(), skip_first);
                if let Some((_, before)) = self.gesture.replace((control.to_string(), tracker)) {
                    self.end_gesture(before.set().mode);
                }
            }
            other => self.shared.executor.press(other, Some(&self.mailbox)),
        }
        self.held.insert(control.to_string(), action);
    }

    /// `native`: what the control does by itself, for a gesture that leaves its click to it.
    pub async fn release(&mut self, control: &str, native: Action) {
        self.button(control, false);
        let Some(action) = self.held.remove(control) else { return };
        if !matches!(action, Action::Gestures(_)) {
            return self.shared.executor.release(&action, Some(&self.mailbox));
        }
        let Some((_, mut tracker)) = self.gesture.take_if(|g| g.0 == control) else { return };
        for ev in tracker.release() {
            self.follow(control, tracker.set(), ev, &native).await;
        }
        self.end_gesture(tracker.set().mode);
    }

    /// The mouse moved while something is held, in counts at the given resolution.
    pub async fn motion(&mut self, dx: i32, dy: i32, dpi: u16) {
        if self.shared.monitoring() {
            self.shared.emit(DaemonEvent::Motion { device: self.device.clone(), dx, dy });
        }
        let Some((control, mut tracker)) = self.gesture.take() else { return };
        for ev in tracker.motion(dx, dy, dpi) {
            self.follow(&control, tracker.set(), ev, &Action::Default).await;
        }
        self.gesture = Some((control, tracker));
    }

    async fn follow(&self, control: &str, set: &GestureSet, ev: GestureEvent, native: &Action) {
        let (gesture, action) = match ev {
            GestureEvent::Scroll { vertical, horizontal } => {
                if let Some(input) = self.shared.executor.input() {
                    input.scroll(vertical, horizontal);
                }
                return;
            }
            GestureEvent::Zoom(factor) => return self.shared.executor.pinch(factor as f64).await,
            GestureEvent::Click if *set.click == Action::Default => ("click", native),
            GestureEvent::Click => ("click", &*set.click),
            GestureEvent::Fire(dir) => (dir.name(), set.action(dir)),
        };
        debug!("{}: gesture {gesture} -> {action:?}", self.device);
        self.shared.emit(DaemonEvent::Gesture { device: self.device.clone(), control: control.into(), gesture });
        self.shared.executor.run(action, Some(&self.mailbox));
    }

    fn end_gesture(&self, mode: GestureMode) {
        if let Some(input) = self.shared.executor.input() {
            input.reset_scroll();
        }
        if mode == GestureMode::Zoom {
            self.shared.executor.end_pinch();
        }
    }

    /// Lets go of everything: the device is gone, or belongs to somebody else for now.
    pub fn let_go(&mut self) {
        if let Some((_, tracker)) = self.gesture.take() {
            self.end_gesture(tracker.set().mode);
        }
        for (control, action) in std::mem::take(&mut self.held) {
            self.button(&control, false);
            self.shared.executor.release(&action, Some(&self.mailbox));
        }
    }
}

/// Also if the task of the device ends in a way that nobody expected.
impl Drop for Hand {
    fn drop(&mut self) {
        self.let_go();
    }
}
