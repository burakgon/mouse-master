//! The service as it runs, with mice that are made up, on a session bus of its own: what a desktop, a window and GitHub
//! see of it. Needs `dbus-daemon`.

use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use tokio::sync::mpsc;
use zbus::Connection;
use zbus::object_server::Interface;
use zbus::zvariant::{OwnedValue, Value as Variant};

const SERVICE: &str = "io.github.burakgon.MouseMaster.Daemon";
const WATCHER: &str = "org.kde.StatusNotifierWatcher";
const WINDOW: &str = "io.github.burakgon.MouseMaster.Window";
const MENU: &str = "com.canonical.dbusmenu";

/// Ends with the test.
struct Runs(Child);

impl Drop for Runs {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

struct Desk {
    bus: Connection,
    dir: tempfile::TempDir,
    _daemon: Runs,
}

impl Desk {
    async fn new() -> Desk {
        let dir = tempfile::tempdir().unwrap();
        let address = format!("unix:path={}", dir.path().join("bus").display());
        // Nothing is started by this bus, and nobody else is on it.
        let config = format!(
            r#"<busconfig><type>session</type><listen>{address}</listen><policy context="default">
            <allow send_destination="*"/><allow receive_sender="*"/><allow own="*"/></policy></busconfig>"#
        );
        std::fs::write(dir.path().join("bus.conf"), config).unwrap();
        let mut daemon = Command::new("dbus-daemon");
        daemon.arg("--nofork").arg(format!("--config-file={}", dir.path().join("bus.conf").display()));
        let daemon = Runs(daemon.spawn().expect("this test needs dbus-daemon"));
        let bus =
            until("the bus", async || zbus::connection::Builder::address(address.as_str()).unwrap().build().await.ok());
        Desk { bus: bus.await, dir, _daemon: daemon }
    }

    fn file(&self, name: &str) -> std::path::PathBuf {
        self.dir.path().join(name)
    }

    async fn service(&self, more: &[(&str, &str)]) -> Runs {
        let mut service = Command::new(env!("CARGO_BIN_EXE_mouse-masterd"));
        service.args(["--demo", "--config"]).arg(self.file("config.toml"));
        service.env("DBUS_SESSION_BUS_ADDRESS", format!("unix:path={}", self.file("bus").display()));
        service.env("XDG_DATA_HOME", self.dir.path()).env_remove("DISPLAY").env_remove("XDG_CURRENT_DESKTOP");
        let service = Runs(service.envs(more.iter().copied()).stdout(Stdio::null()).spawn().unwrap());
        let ready = async || (self.state().await?["devices"].as_array()?.len() == 3).then_some(());
        until("its three mice", ready).await;
        service
    }

    async fn call<B: serde::Serialize + zbus::zvariant::DynamicType>(
        &self,
        name: &str,
        path: &str,
        interface: &str,
        method: &str,
        body: &B,
    ) -> zbus::Result<zbus::Message> {
        self.bus.call_method(Some(name), path, Some(interface), method, body).await
    }

    async fn say(&self, request: Value) -> Option<Value> {
        let (path, interface) = ("/io/github/burakgon/MouseMaster/Daemon", "io.github.burakgon.MouseMaster.Daemon2");
        let reply = self.call(SERVICE, path, interface, "Say", &request.to_string()).await.ok()?;
        serde_json::from_str(reply.body().deserialize().ok()?).ok()
    }

    async fn state(&self) -> Option<Value> {
        Some(self.say(json!({ "cmd": "state" })).await?["state"].take())
    }

    async fn is_there(&self, name: &str) -> bool {
        let bus = zbus::fdo::DBusProxy::new(&self.bus).await.unwrap();
        bus.name_has_owner(name.try_into().unwrap()).await.unwrap()
    }

    /// Another program, there for as long as this is kept. It listens before anybody can see its name.
    async fn program(&self, name: &'static str, path: &'static str, answers: impl Interface) -> Connection {
        let address = format!("unix:path={}", self.file("bus").display());
        let program = zbus::connection::Builder::address(address.as_str()).unwrap().name(name).unwrap();
        program.serve_at(path, answers).unwrap().build().await.unwrap()
    }

    /// From now on somebody draws symbols. Tells which ones there are.
    async fn draws(&self) -> (Connection, mpsc::UnboundedReceiver<String>) {
        let (tx, rx) = mpsc::unbounded_channel();
        (self.program(WATCHER, "/StatusNotifierWatcher", Watcher(tx)).await, rx)
    }

    async fn symbol(&self, item: &str, property: &str) -> OwnedValue {
        let (path, interface) = ("/StatusNotifierItem", "org.freedesktop.DBus.Properties");
        let asked = self.call(item, path, interface, "Get", &("org.kde.StatusNotifierItem", property)).await;
        asked.unwrap().body().deserialize().unwrap()
    }

    /// Every line of the menu: its number, what it says, and whether it does something.
    async fn menu(&self, item: &str) -> Vec<(i32, String, bool)> {
        type Item = (i32, std::collections::HashMap<String, OwnedValue>, Vec<OwnedValue>);
        let asked = self.call(item, "/MenuBar", MENU, "GetLayout", &(0, -1, Vec::<String>::new())).await.unwrap();
        let (_, root): (u32, Item) = asked.body().deserialize().unwrap();
        let line = |item: OwnedValue| {
            let (id, mut has, _) = Item::try_from(item).unwrap();
            let label = has.remove("label").map(|l| String::try_from(l).unwrap()).unwrap_or_default();
            let works = has.remove("enabled").is_none_or(|e| bool::try_from(e).unwrap());
            (id, label, works)
        };
        root.2.into_iter().map(line).collect()
    }

    /// Waits until the menu has a line that begins like this, and gives its number.
    async fn line(&self, item: &str, begins: &str) -> i32 {
        let find = async || self.menu(item).await.into_iter().find(|l| l.1.starts_with(begins)).map(|l| l.0);
        until(begins, find).await
    }

    async fn click(&self, item: &str, line: &str) {
        let id = self.line(item, line).await;
        self.call(item, "/MenuBar", MENU, "Event", &(id, "clicked", Variant::I32(0), 0u32)).await.unwrap();
    }
}

async fn until<T>(what: &str, mut look: impl AsyncFnMut() -> Option<T>) -> T {
    let since = Instant::now();
    loop {
        if let Some(found) = look().await {
            return found;
        }
        assert!(since.elapsed() < Duration::from_secs(10), "{what} did not come");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

struct Watcher(mpsc::UnboundedSender<String>);

#[zbus::interface(name = "org.kde.StatusNotifierWatcher")]
impl Watcher {
    fn register_status_notifier_item(&self, service: String) {
        let _ = self.0.send(service);
    }
    #[zbus(property)]
    fn is_status_notifier_host_registered(&self) -> bool {
        true
    }
}

/// A window that closes when it is asked to.
struct Window;

#[zbus::interface(name = "io.github.burakgon.MouseMaster.Window1")]
impl Window {
    async fn leave(&self, #[zbus(connection)] bus: &Connection) {
        bus.release_name(WINDOW).await.unwrap();
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_symbol_in_the_tray() {
    let desk = Desk::new().await;
    let mut service = desk.service(&[]).await;
    // Nobody draws symbols yet, and that is no trouble. Then somebody does.
    let (_panel, mut symbols) = desk.draws().await;
    let next = async |symbols: &mut mpsc::UnboundedReceiver<String>| {
        tokio::time::timeout(Duration::from_secs(5), symbols.recv()).await.expect("a symbol").unwrap()
    };
    let item = next(&mut symbols).await;

    let labels = || async { desk.menu(&item).await.into_iter().map(|l| l.1).collect::<Vec<_>>() };
    desk.line(&item, "USB Optical Mouse").await;
    let menu = labels().await;
    let battery = desk.state().await.unwrap()["devices"][0]["battery"]["percent"].to_string();
    assert!(menu.iter().any(|l| l.starts_with("MX Master 3S  ") && l.contains(&format!("{battery}%"))), "{menu:?}");
    let rest = ["", "Open Mouse Master", "Pause", "", "Quit Mouse Master"];
    assert_eq!(menu[3..], rest);
    let text = async |property: &str| String::try_from(desk.symbol(&item, property).await).unwrap();
    assert_eq!(text("IconName").await, "io.github.burakgon.MouseMaster-symbolic");
    // Nobody may press keys in the demo.
    assert_eq!(text("Status").await, "Active");
    type Tip = (String, Vec<(i32, i32, Vec<u8>)>, String, String);
    let tip = Tip::try_from(desk.symbol(&item, "ToolTip").await).unwrap();
    assert!(menu.contains(&tip.2) && tip.2.contains('%'), "{tip:?}");

    desk.click(&item, "Pause").await;
    desk.line(&item, "Resume").await;
    assert_eq!(desk.state().await.unwrap()["config"]["general"]["paused"], true);
    assert_eq!(text("IconName").await, "io.github.burakgon.MouseMaster-paused-symbolic");
    desk.click(&item, "Resume").await;
    desk.line(&item, "Pause").await;

    // What its owner calls a mouse is in there as it was written.
    let id = desk.state().await.unwrap()["devices"][0]["id"].clone();
    let config = json!({ "title": "my_mouse", "settings": {}, "bindings": { "buttons": {} }, "profiles": [] });
    desk.say(json!({ "cmd": "set-device-config", "device": id, "deviceConfig": config })).await;
    desk.line(&item, "my__mouse").await;

    let show = async |on: bool| {
        desk.say(json!({ "cmd": "set-general", "general": { "showMenuBarIcon": on } })).await.unwrap();
    };
    show(false).await;
    until("no symbol", async || (!desk.is_there(&item).await).then_some(())).await;
    show(true).await;
    let item = next(&mut symbols).await;

    // The window would have the service come back, so it goes first.
    let _window = desk.program(WINDOW, "/io/github/burakgon/MouseMaster/Window", Window).await;
    desk.click(&item, "Quit Mouse Master").await;
    let ended = until("the end", async || service.0.try_wait().unwrap()).await;
    assert!(ended.success() && !desk.is_there(WINDOW).await);
}

/// Answers like GitHub. What it says can be changed.
fn github(answer: Arc<Mutex<String>>) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}/", listener.local_addr().unwrap());
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let mut lines = BufReader::new(stream.try_clone().unwrap());
            while lines.read_line(&mut String::new()).unwrap_or(0) > 2 {}
            let text = answer.lock().unwrap().clone();
            let _ =
                write!(stream, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}", text.len());
        }
    });
    address
}

fn release(version: &str, address: &str) -> String {
    let file = |name: &str| json!({ "name": name, "browser_download_url": address, "size": 5 });
    let files = [file("Mouse-Master-x86_64.AppImage"), file("Mouse-Master-x86_64.AppImage.sig")];
    json!({ "tag_name": format!("v{version}"), "body": "New", "html_url": "https://x", "assets": files }).to_string()
}

fn settled(dir: &Path) -> std::path::PathBuf {
    let file = dir.join("bin/mouse-master");
    std::fs::create_dir_all(dir.join("bin")).unwrap();
    std::fs::create_dir_all(dir.join("mouse-master")).unwrap();
    std::fs::write(&file, "old").unwrap();
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
    std::fs::write(dir.join("mouse-master/place"), file.as_os_str().as_encoded_bytes()).unwrap();
    file
}

#[tokio::test(flavor = "multi_thread")]
async fn newer_versions() {
    let desk = Desk::new().await;
    let answer = Arc::new(Mutex::new(String::new()));
    let address = github(answer.clone());
    let file = settled(desk.dir.path());
    std::fs::write(desk.file("config.toml"), "[general]\ncheckForUpdates = false\n").unwrap();
    let service = desk.service(&[("MOUSE_MASTER_FEED", &address)]).await;
    let (_panel, mut symbols) = desk.draws().await;
    let item = symbols.recv().await.unwrap();
    let update = async || desk.state().await.unwrap()["update"].take();
    assert_eq!(update().await["phase"], "idle");

    let look = json!({ "cmd": "check-updates" });
    *answer.lock().unwrap() = release("0.9.0", &address);
    assert_eq!(desk.say(look.clone()).await.unwrap(), json!({ "ok": true, "text": "This is the newest" }));
    *answer.lock().unwrap() = "<html>".into();
    let trouble = desk.say(look.clone()).await.unwrap();
    assert_eq!((&trouble["ok"], &trouble["error"]), (&json!(false), &update().await["error"]));

    // Nobody wants it to come by itself.
    *answer.lock().unwrap() = release("9.0.0", &address);
    assert_eq!(desk.say(look.clone()).await.unwrap()["text"], "There is Mouse Master 9.0.0");
    let now = update().await;
    assert_eq!(
        (&now["available"], &now["latestVersion"], &now["notes"]),
        (&json!(true), &json!("9.0.0"), &json!("New"))
    );
    assert!(now["checkedAt"].as_u64().unwrap() > 1_700_000_000_000 && now["error"].is_null());
    desk.line(&item, "Get Mouse Master 9.0.0").await;

    // What isn't signed by us never gets there, whoever asks for it.
    let trouble = desk.say(json!({ "cmd": "install-update" })).await.unwrap();
    assert!(trouble["error"].as_str().is_some(), "{trouble}");
    assert_eq!((std::fs::read_to_string(&file).unwrap().as_str(), &update().await["phase"]), ("old", &json!("idle")));
    drop(service);

    // It was put in place some time ago, and only waits.
    let kept =
        json!({ "seen": "2.0.0", "ran": "2.0.0", "waits": { "version": "9.0.0", "tried": false }, "devices": [] });
    std::fs::write(desk.file("config.state.json"), kept.to_string()).unwrap();
    until("the end", async || (!desk.is_there(SERVICE).await).then_some(())).await;
    let service = desk.service(&[("MOUSE_MASTER_FEED", &address)]).await;
    assert_eq!(update().await["phase"], "ready");
    let item = symbols.recv().await.unwrap();
    desk.line(&item, "Restart: Mouse Master 9.0.0 is here").await;
    drop(service);

    // It was to take over, and didn't start. That is still so when it is found once more.
    std::fs::write(desk.file("config.state.json"), kept.to_string().replace("false", "true")).unwrap();
    until("the end", async || (!desk.is_there(SERVICE).await).then_some(())).await;
    let service = desk.service(&[("MOUSE_MASTER_FEED", &address)]).await;
    let in_vain = async || update().await["error"].as_str().is_some_and(|e| e.starts_with("Mouse Master 9.0.0 didn’t"));
    until("why it didn't", async || in_vain().await.then_some(())).await;
    assert_eq!(desk.say(look.clone()).await.unwrap()["text"], "There is Mouse Master 9.0.0");
    assert!(in_vain().await);
    drop(service);

    // Somebody has built this one by hand, and looks after it.
    std::fs::remove_file(desk.file("mouse-master/place")).unwrap();
    until("the end", async || (!desk.is_there(SERVICE).await).then_some(())).await;
    let _service = desk.service(&[("MOUSE_MASTER_FEED", &address)]).await;
    assert!(update().await.is_null() && desk.say(look).await.unwrap()["error"].as_str().is_some());
}

#[tokio::test(flavor = "multi_thread")]
async fn it_goes_at_once_whatever_it_waits_for() {
    let desk = Desk::new().await;
    settled(desk.dir.path());
    // Somebody takes the call, and never says a word.
    let silent = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let feed = format!("http://{}/", silent.local_addr().unwrap());
    let mut service = desk.service(&[("MOUSE_MASTER_FEED", &feed)]).await;
    let looks = desk.say(json!({ "cmd": "check-updates" }));
    let ends = async {
        let _call = silent.accept().await.unwrap();
        desk.say(json!({ "cmd": "set-general", "general": { "sounds": false } })).await.unwrap();
        let since = Instant::now();
        unsafe { libc::kill(service.0.id() as i32, libc::SIGTERM) };
        let ended = until("the end", async || service.0.try_wait().unwrap()).await;
        assert!(ended.success() && since.elapsed() < Duration::from_secs(2), "after {:?}", since.elapsed());
    };
    assert!(tokio::join!(looks, ends).0.is_none());
    let saved = std::fs::read_to_string(desk.file("config.toml")).unwrap();
    assert!(saved.contains("sounds = false"), "{saved}");
}
