//! The service behind the window, on the session bus. It may go and come back, as with every update.

use std::{
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering::Relaxed},
    },
    time::Duration,
};

use futures_util::{FutureExt, StreamExt, stream};
use serde_json::{Value, json};
use start::{
    File, rules,
    settle::{self, Places},
};
use tauri::WebviewWindow;
use tokio::sync::watch;
use zbus::{Connection, MatchRule, MessageStream, fdo::DBusProxy, message::Type};

use crate::window;

const NAME: &str = settle::SERVICE;
const PATH: &str = "/io/github/burakgon/MouseMaster/Daemon";
const INTERFACE: &str = "io.github.burakgon.MouseMaster.Daemon2";

pub struct Agent {
    window: WebviewWindow,
    /// The line to the session bus. It is there once the file has settled in, and the service is the one of this window.
    bus: watch::Sender<Option<zbus::Result<Connection>>>,
    /// What the page wants to hear: nothing yet, how everything is, or also what the hand does.
    hello: Mutex<Option<bool>>,
    away: AtomicBool,
    quits: AtomicBool,
}

enum News {
    Said(zbus::Message),
    Owner(bool),
}

impl Agent {
    pub fn new(window: WebviewWindow) -> Self {
        Agent {
            window,
            bus: watch::channel(None).0,
            hello: Mutex::default(),
            away: AtomicBool::new(false),
            quits: AtomicBool::new(false),
        }
    }

    pub async fn begin(self: Arc<Self>) {
        let bus = match Connection::session().await {
            Ok(bus) => bus,
            Err(e) => {
                eprintln!("There is no session bus: {e}");
                self.bus.send_replace(Some(Err(e)));
                return;
            }
        };
        if !window::be_the_only_one(&self.window, &bus).await {
            return;
        }
        let _ = tauri::async_runtime::spawn_blocking(settle_in).await;
        let (listener, line) = (self.clone(), bus.clone());
        tauri::async_runtime::spawn(async move {
            if let Err(e) = listener.listen(&line).await {
                eprintln!("The service can't be heard: {e}");
            }
        });
        self.bus.send_replace(Some(Ok(bus)));
    }

    /// Answers with a `Reply`, whatever happens.
    pub async fn ask(self: &Arc<Self>, request: Value) -> String {
        let failed = |e: String| json!({ "ok": false, "error": e }).to_string();
        match request["cmd"].as_str() {
            Some("hello") => *self.hello.lock().unwrap() = Some(request["flag"] == true),
            Some("monitor") => {
                if let Some(hand) = self.hello.lock().unwrap().as_mut() {
                    *hand = request["flag"] == true;
                }
            }
            // A password is asked for by somebody who has a window. Then the service looks again.
            Some("allow") => {
                if let Ok(Err(e)) = tauri::async_runtime::spawn_blocking(rules::allow).await {
                    return failed(e);
                }
            }
            Some("quit") => self.quits.store(true, Relaxed),
            _ => {}
        }
        let reply = self.tell(&request).await;
        if self.quits.load(Relaxed) {
            let _ = self.window.close();
        }
        match reply {
            Ok(reply) => reply.to_string(),
            Err(e) => {
                if request["cmd"] == "hello" {
                    self.clone().bring_back();
                }
                failed(e)
            }
        }
    }

    async fn tell(&self, request: &Value) -> Result<Value, String> {
        let mut line = self.bus.subscribe();
        let bus = line.wait_for(Option::is_some).await.ok().and_then(|bus| bus.clone());
        // If the service isn't there, the bus starts it.
        let said = match bus.unwrap_or(Err(zbus::Error::InterfaceNotFound)) {
            Ok(bus) => bus.call_method(Some(NAME), PATH, Some(INTERFACE), "Say", &(request.to_string(),)).await,
            Err(e) => Err(e),
        };
        let said = said.and_then(|m| m.body().deserialize::<String>());
        let mut reply: Value = match said {
            Ok(text) => serde_json::from_str(&text).map_err(|e| e.to_string())?,
            Err(e) => {
                eprintln!("The service doesn't answer: {e}");
                return Err("What works behind this window isn’t there right now.".into());
            }
        };
        complete(&mut reply["state"]);
        if reply["state"].is_null() {
            reply.as_object_mut().map(|r| r.remove("state"));
        }
        Ok(reply)
    }

    /// Hears what the service says, and whether it is there.
    async fn listen(self: Arc<Self>, bus: &Connection) -> zbus::Result<()> {
        let rule = MatchRule::builder()
            .msg_type(Type::Signal)
            .sender(NAME)?
            .path(PATH)?
            .interface(INTERFACE)?
            .member("Said")?
            .build();
        let said = MessageStream::for_match_rule(rule, bus, Some(1024))
            .await?
            .filter_map(|m| async { m.ok().map(News::Said) });
        let desk = DBusProxy::new(bus).await?;
        let owners = desk.receive_name_owner_changed_with_args(&[(0, NAME)]).await?;
        let owners =
            owners.filter_map(|change| async move { Some(News::Owner(change.args().ok()?.new_owner().is_some())) });
        let mut news = stream::select(Box::pin(said), Box::pin(owners));
        while let Some(first) = news.next().await {
            // Whatever is there already goes together: a hand that moves says a lot.
            let mut messages = Vec::new();
            let mut next = Some(first);
            while let Some(one) = next {
                match one {
                    News::Said(message) => {
                        let text = message.body().deserialize::<String>().unwrap_or_default();
                        if let Ok(mut message) = serde_json::from_str::<Value>(&text) {
                            complete(&mut message["state"]);
                            if message["state"].is_null() {
                                message.as_object_mut().map(|m| m.remove("state"));
                            }
                            messages.push(message);
                        }
                    }
                    News::Owner(false) if !self.quits.load(Relaxed) => {
                        messages.push(json!({ "event": "gone" }));
                        self.clone().bring_back();
                    }
                    News::Owner(_) => {}
                }
                next = news.next().now_or_never().flatten();
            }
            window::tell(&self.window, &messages);
        }
        Ok(())
    }

    /// Asks until the service answers. Then the page is told how everything is.
    fn bring_back(self: Arc<Self>) {
        if self.away.swap(true, Relaxed) {
            return;
        }
        tauri::async_runtime::spawn(async move {
            while !self.quits.load(Relaxed) {
                let Some(flag) = *self.hello.lock().unwrap() else { break };
                if let Ok(reply) = self.tell(&json!({ "cmd": "hello", "flag": flag })).await {
                    window::tell(&self.window, &[json!({ "event": "state", "state": reply["state"] })]);
                    break;
                }
                tokio::time::sleep(Duration::from_secs(1)).await;
            }
            self.away.store(false, Relaxed);
        });
    }

    pub async fn at_login(&self, starts: bool) -> Result<(), String> {
        let done = tauri::async_runtime::spawn_blocking(move || settle::at_login(&Places::new()?, starts).ok()).await;
        done.ok().flatten().ok_or_else(|| "This system doesn’t let Mouse Master decide that.".into())
    }
}

/// Whether it starts at login is known here, and not by the service.
fn complete(state: &mut Value) {
    if let Some((state, places)) = state.as_object_mut().zip(Places::new()) {
        state.entry("start").or_insert_with(|| settle::starts_at_login(&places).into());
    }
}

/// The first time that this file runs. The window is on its way meanwhile.
fn settle_in() {
    let Some((this, places)) = File::this().zip(Places::new()) else { return };
    if settle::is_settled(&this, &places) {
        return;
    }
    if let Err(e) = settle::settle(&this, &places, zbus::blocking::Connection::session().ok().as_ref()) {
        eprintln!("Mouse Master can't settle in: {e}");
    }
}
