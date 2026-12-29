//! What clients can ask for, and what there is to tell them.

use std::sync::Arc;

use serde_json::{Map, Value};
use tracing::info;

use crate::actions::catalog;
use crate::config::{Config, DeviceConfig};
use crate::conflicts;
use crate::contract::{AppInFront, Permissions, Reply, Request, State};
use crate::devices::{Command, DaemonEvent, DeviceMsg, Outcome, Shared};
use crate::memory::VERSION;

impl Shared {
    pub fn state(&self) -> State {
        let desktop = self.executor.desktop();
        let app = self.active_app.borrow().clone();
        let id = if app.desktop_file.is_empty() { app.app_id } else { app.desktop_file };
        State {
            agent_version: VERSION,
            os: "linux",
            desktop,
            devices: self.registry.snapshots(),
            config: self.config.get(),
            permissions: Permissions { hear: self.denied.lock().is_empty(), press: self.input_available() },
            active_app: (!id.is_empty()).then_some(AppInFront { id, name: app.name }),
            follows_apps: (!*self.follows_apps.borrow()).then_some(false),
            conflicts: self.conflicts.lock().clone(),
            update: self.updates.now(),
            news: self.memory.news(),
            actions: catalog::available(desktop),
        }
    }

    /// Does what a client asks for. `hello` and `monitor` only mean something to whoever knows the client.
    pub async fn answer(self: &Arc<Self>, request: Request) -> Reply {
        if let Request::Hello { .. } | Request::State = request {
            return Reply { ok: true, state: Some(self.state()), ..Default::default() };
        }
        match self.act(request).await {
            Ok(text) => Reply { ok: true, text, ..Default::default() },
            Err(error) => Reply { error: Some(error), ..Default::default() },
        }
    }

    /// May have something to say about it.
    async fn act(self: &Arc<Self>, request: Request) -> Result<Option<String>, String> {
        match request {
            Request::Hello { .. } | Request::State | Request::Monitor { .. } => {}
            Request::SetDeviceConfig { device, device_config } => self.set_device(&device, *device_config)?,
            Request::SetGeneral { general } => self.set_general(general)?,
            Request::SetConfig { name } => {
                let mut config =
                    Config::parse(&name).map_err(|e| format!("These aren’t settings of Mouse Master: {e:#}"))?;
                for (id, c) in &mut config.devices {
                    if let Some(mouse) = self.registry.snapshot(id) {
                        mouse.fit(&mut c.settings);
                    }
                }
                self.config.update(|c| *c = config);
                self.configured();
            }
            Request::SwitchHost { device, host } => self.command(&device, Command::SwitchHost(host)).await?,
            Request::SetHostName { device, host, name } => {
                self.command(&device, Command::SetHostName(host, name)).await?;
            }
            Request::PlayHaptic { device, name } => self.command(&device, Command::PlayHaptic(name)).await?,
            Request::RunAction { device, action } => {
                let online = || self.registry.snapshots().iter().find(|d| d.online).map(|d| d.id.clone());
                let mailbox = device.or_else(online).and_then(|id| self.registry.mailbox(&id));
                self.executor.run(&action, mailbox.as_ref());
            }
            Request::ResetDevice { device } => {
                let mouse = self.registry.snapshot(&device).ok_or("There is no such mouse.")?;
                self.config.update_device(&device, |c| {
                    // What its owner says about it isn't a setting.
                    let (title, look) = (c.title.take(), c.look.take());
                    let (name, bindings) = (mouse.name.clone(), mouse.first_bindings());
                    *c = DeviceConfig { name, title, look, bindings, ..Default::default() };
                });
                self.configured();
            }
            Request::ForgetDevice { device } => {
                if self.registry.mailbox(&device).is_some() {
                    return Err("This mouse is connected.".into());
                }
                self.registry.remove(&device);
                self.config.update(|c| c.devices.remove(&device));
                self.emit(DaemonEvent::Changed);
            }
            Request::Allow {} => return Err("Only the window can ask for that.".into()),
            Request::QuitConflict { name } => conflicts::quit(self, &name)?,
            Request::CheckUpdates => return self.check_updates().await.map(Some),
            Request::InstallUpdate => self.install_update().await?,
            Request::SeenNews => {
                self.memory.seen_news();
                self.emit(DaemonEvent::Changed);
            }
            Request::Quit => self.quit.notify_one(),
        }
        Ok(None)
    }

    fn set_device(&self, id: &str, mut config: DeviceConfig) -> Outcome {
        let mouse = self.registry.snapshot(id);
        if mouse.is_none() && !self.config.has_device(id) {
            return Err("There is no such mouse.".into());
        }
        if let Some(mouse) = mouse {
            mouse.fit(&mut config.settings);
        }
        self.config.update_device(id, |c| {
            // The mouse says that, and nobody else.
            config.name = std::mem::take(&mut c.name);
            *c = config;
        });
        self.configured();
        Ok(())
    }

    fn set_general(&self, change: Map<String, Value>) -> Outcome {
        let before = self.config.general();
        let mut all = serde_json::to_value(&before).map_err(|e| e.to_string())?;
        if let Some(all) = all.as_object_mut() {
            all.extend(change);
        }
        let mut general: crate::config::General = serde_json::from_value(all).map_err(|e| e.to_string())?;
        general.low_battery_percent = general.low_battery_percent.min(100);
        let paused = general.paused;
        if general.check_for_updates && !before.check_for_updates {
            self.updates.wanted.notify_one();
        }
        self.config.update(|c| c.general = general);
        if paused != before.paused {
            info!("{}", if paused { "paused" } else { "resumed" });
            self.osd(if paused { "Mouse Master paused" } else { "Mouse Master resumed" });
        }
        self.configured();
        Ok(())
    }

    /// The settings are different now: every mouse looks for what that means to it, and clients see it.
    fn configured(&self) {
        self.tell_all(|| DeviceMsg::Configure);
        self.emit(DaemonEvent::Changed);
    }
}
