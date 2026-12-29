//! `mouse-masterctl`: control the Mouse Master service from a terminal.

use std::io::IsTerminal;

use anyhow::{Context, Result, anyhow, bail};
use clap::{Parser, Subcommand};
use futures::StreamExt;
use serde_json::{Value, json};

const BUS_NAME: &str = "io.github.burakgon.MouseMaster.Daemon";
const OBJECT_PATH: &str = "/io/github/burakgon/MouseMaster/Daemon";
const INTERFACE: &str = "io.github.burakgon.MouseMaster.Daemon2";
/// Everything a button can do, with its name.
const ACTIONS: &str = include_str!("../../../../contract/actions.json");

#[derive(Parser)]
#[command(name = "mouse-masterctl", version = mouse_master_update::VERSION, about = "Control Mouse Master from the command line")]
struct Cli {
    #[command(subcommand)]
    command: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// List the mice.
    List,
    /// Show everything about a mouse.
    Info {
        /// Its id or a part of its name (default: the first one).
        device: Option<String>,
        /// Print raw JSON.
        #[arg(long)]
        json: bool,
    },
    /// Change settings, e.g. `set dpi=1600 smartShift=true smartShiftThreshold=12`; `null` takes one away.
    Set {
        #[arg(short, long)]
        device: Option<String>,
        /// key=value pairs; values are JSON (numbers, true/false, "strings").
        #[arg(required = true)]
        settings: Vec<String>,
    },
    /// Bind a button: `bind gesture gestures`, `bind back copy`, `bind middle default`.
    Bind {
        #[arg(short, long)]
        device: Option<String>,
        /// Only while this app is in front: the id or name of its profile.
        #[arg(short, long)]
        profile: Option<String>,
        /// Which button (gesture, middle, back, forward, mode-shift, button-6, cid-XXXX).
        control: String,
        /// The id of an action, `default`, `none`, or an action as JSON.
        action: String,
    },
    /// Run an action once: `run mission-control`, `run '{"type":"keys","keys":["KEY_LEFTCTRL","KEY_T"]}'`.
    Run {
        #[arg(short, long)]
        device: Option<String>,
        action: String,
    },
    /// List the actions that work on this desktop.
    Actions,
    /// Print button presses, gestures and changes as they happen.
    Monitor {
        /// Also print raw motion while a gesture button is held.
        #[arg(long)]
        motion: bool,
    },
    /// Every mouse is as it came for now.
    Pause,
    /// Back to what is set.
    Resume,
    /// Print the settings as JSON.
    Config,
    /// Check permissions, the service and conflicting tools.
    Doctor,
    /// Switch a mouse to another of its computers, counted from 1.
    Host {
        #[arg(short, long)]
        device: Option<String>,
        host: u8,
    },
    /// Look for a newer version.
    Update {
        /// Change to it now, if there is one.
        #[arg(long)]
        install: bool,
    },
}

struct Client {
    conn: zbus::Connection,
}

impl Client {
    /// Says a request of `contract/types.ts`, and gives back the answer to it.
    async fn say(&self, request: Value) -> Result<Value> {
        let answer =
            self.conn.call_method(Some(BUS_NAME), OBJECT_PATH, Some(INTERFACE), "Say", &(request.to_string(),)).await;
        let message = answer.map_err(|e| match e {
            zbus::Error::MethodError(name, ..) if name.as_str() == "org.freedesktop.DBus.Error.ServiceUnknown" => {
                anyhow!("Mouse Master isn’t running. Open its window, or: systemctl --user start mouse-master")
            }
            other => anyhow!(other),
        })?;
        let reply: Value = serde_json::from_str(&message.body().deserialize::<String>()?)?;
        if reply["ok"] == true {
            Ok(reply)
        } else {
            bail!("{}", reply["error"].as_str().unwrap_or("That didn’t work."))
        }
    }

    async fn state(&self) -> Result<Value> {
        Ok(self.say(json!({ "cmd": "state" })).await?["state"].take())
    }

    async fn pause(&self, paused: bool) -> Result<()> {
        self.say(json!({ "cmd": "set-general", "general": { "paused": paused } })).await.map(|_| ())
    }

    /// Changes what is set for a mouse, and gives back what is set then.
    async fn change(
        &self,
        state: &Value,
        mouse: &Value,
        change: impl FnOnce(&mut Value) -> Result<()>,
    ) -> Result<Value> {
        let id = text(&mouse["id"]);
        let mut config = state["config"]["devices"][id].clone();
        change(&mut config)?;
        self.say(json!({ "cmd": "set-device-config", "device": id, "deviceConfig": config })).await?;
        Ok(self.state().await?["config"]["devices"][id].take())
    }
}

/// The mouse whose id or name fits, or the first one that is there.
fn pick<'a>(state: &'a Value, query: Option<&str>) -> Result<&'a Value> {
    let devices = state["devices"].as_array().filter(|d| !d.is_empty()).context("There is no mouse.")?;
    let Some(query) = query else {
        return Ok(devices.iter().find(|d| d["online"] == true).unwrap_or(&devices[0]));
    };
    let q = query.to_lowercase();
    let is = |d: &&Value| d["id"].as_str().is_some_and(|id| id.to_lowercase() == q);
    let fits = |d: &&Value| name(state, d).to_lowercase().contains(&q) || text(&d["name"]).to_lowercase().contains(&q);
    devices
        .iter()
        .find(is)
        .or_else(|| devices.iter().find(fits))
        .with_context(|| format!("No mouse is called {query:?}."))
}

fn text(v: &Value) -> &str {
    v.as_str().unwrap_or_default()
}

/// Whether a mouse is known not to have what a setting is about.
fn cannot(mouse: &Value, setting: &str) -> bool {
    // These have the same name among what it can do.
    let abilities = ["dpi", "pointerSpeed", "scrollSpeed", "invertScroll", "smoothScroll", "smartShift", "haptics"];
    abilities.contains(&setting) && matches!(mouse["capabilities"][setting], Value::Null | Value::Bool(false))
}

/// What its owner calls a mouse, or what it says itself.
fn name<'a>(state: &'a Value, device: &'a Value) -> &'a str {
    let title = &state["config"]["devices"][text(&device["id"])]["title"];
    title.as_str().filter(|t| !t.is_empty()).unwrap_or(text(&device["name"]))
}

/// What the buttons do everywhere, or while one app is in front.
fn bindings<'a>(config: &'a mut Value, profile: Option<&str>) -> Result<&'a mut Value> {
    let Some(p) = profile else { return Ok(&mut config["bindings"]) };
    let mut profiles = config["profiles"].as_array_mut().into_iter().flatten();
    let found = profiles.find(|x| x["id"] == p || text(&x["name"]).eq_ignore_ascii_case(p));
    Ok(&mut found.with_context(|| format!("Nothing is set for {p:?}."))?["bindings"])
}

/// An action as somebody writes it. One that would do nothing on this desktop isn't taken.
fn parse_action(state: &Value, s: &str) -> Result<Value> {
    let action = match s.trim() {
        s if s.starts_with('{') => serde_json::from_str(s).context("This action isn’t JSON.")?,
        s @ ("default" | "none" | "gestures") => json!({ "type": s }),
        id if actions().iter().any(|a| a["id"] == id) => json!({ "type": "builtin", "id": id }),
        other => bail!("There is no action {other:?}. “mouse-masterctl actions” lists them."),
    };
    let kind = text(&action["type"]);
    let id = if kind == "builtin" { text(&action["id"]) } else { kind };
    if matches!(kind, "builtin" | "text" | "shortcut") && !works(state, id) {
        bail!("That does nothing on this desktop: {}.", describe(&action));
    }
    Ok(action)
}

fn actions() -> Vec<Value> {
    serde_json::from_str(ACTIONS).unwrap_or_default()
}

fn works(state: &Value, id: &str) -> bool {
    state["actions"].as_array().is_some_and(|here| here.iter().any(|a| a == id))
}

/// Some have a name of their own on Linux.
fn called(action: &Value) -> &str {
    action["linux"].as_str().unwrap_or(text(&action["name"]))
}

fn style(code: &str, text: &str) -> String {
    if std::io::stdout().is_terminal() { format!("\x1b[{code}m{text}\x1b[0m") } else { text.to_string() }
}

fn battery(d: &Value) -> String {
    let b = &d["battery"];
    let percent = b["percent"].as_u64().map(|p| format!("{p}%"));
    match (percent, b["charging"] == true) {
        (Some(p), true) => format!("{p}, charging"),
        (Some(p), false) => p,
        (None, true) => "charging".into(),
        (None, false) => "—".into(),
    }
}

fn connection(d: &Value) -> &str {
    let c = &d["connection"];
    c["receiverName"].as_str().unwrap_or(match text(&c["transport"]) {
        "bluetooth" => "Bluetooth",
        "receiver" => "Receiver",
        _ => "USB",
    })
}

fn key_label(name: &str) -> String {
    let k = name.trim_start_matches("KEY_");
    match k {
        "LEFTCTRL" | "RIGHTCTRL" => "Ctrl".into(),
        "LEFTSHIFT" | "RIGHTSHIFT" => "Shift".into(),
        "LEFTALT" => "Alt".into(),
        "RIGHTALT" => "AltGr".into(),
        "LEFTMETA" | "RIGHTMETA" => "Super".into(),
        k => {
            let mut c = k.chars();
            c.next().map(|f| f.to_string() + &c.as_str().to_lowercase()).unwrap_or_default()
        }
    }
}

/// An action in a few words.
fn describe(action: &Value) -> String {
    match action["type"].as_str().unwrap_or("default") {
        "default" => "as it came".into(),
        "none" => "nothing".into(),
        "builtin" => {
            let id = text(&action["id"]);
            actions().iter().find(|a| a["id"] == id).map_or(id, called).to_string()
        }
        "keys" => {
            let keys = action["keys"].as_array().into_iter().flatten().map(|k| key_label(text(k)));
            keys.collect::<Vec<_>>().join("+")
        }
        "mouse" => format!("{} button", text(&action["button"])),
        "command" => format!("run “{}”", text(&action["command"])),
        "open" => format!("open {}", text(&action["target"])),
        "text" => format!("type “{}”", text(&action["text"])),
        "set-dpi" => format!("{} DPI", action["dpi"]),
        "shift-dpi" => format!("{} DPI while held", action["dpi"]),
        "switch-host" => format!("computer {}", action["host"].as_u64().unwrap_or(0) + 1),
        "macro" => format!("{} steps", action["steps"].as_array().map_or(0, |s| s.len())),
        "gestures" => match text(&action["mode"]) {
            "pan" => "hold and move to scroll".into(),
            "zoom" => "hold and move to zoom".into(),
            _ => {
                let ways = [("up", "↑"), ("down", "↓"), ("left", "←"), ("right", "→"), ("click", "click")];
                ways.map(|(way, arrow)| format!("{arrow} {}", describe(&action[way]))).join(", ")
            }
        },
        other => other.to_string(),
    }
}

fn print_info(state: &Value, d: &Value) {
    let online = if d["online"] == true { style("32", "connected") } else { style("90", "not connected") };
    println!("{}  {online}  {}", style("1", name(state, d)), style("90", text(&d["id"])));
    let line = |what: &str, value: String| println!("  {what:<12} {value}");
    line("model", [text(&d["maker"]), text(&d["name"])].join(" ").trim().to_string());
    line("connection", connection(d).to_string());
    line("battery", battery(d));
    if let Some(e) = d["error"].as_str() {
        line("trouble", style("31", e));
    }
    if let Some(main) = d["firmware"].get(0) {
        line("firmware", text(&main["version"]).to_string());
    }
    let (now, caps) = (&d["state"], &d["capabilities"]);
    if !now["dpi"].is_null() {
        line("pointer", format!("{} DPI ({} to {})", now["dpi"], caps["dpi"]["min"], caps["dpi"]["max"]));
    }
    if let Some(mode) = now["wheelMode"].as_str() {
        let shift = match now["smartShiftThreshold"].as_u64() {
            None | Some(0 | 255) => "SmartShift off".to_string(),
            Some(t) => format!("SmartShift at {t}"),
        };
        line("wheel", format!("{mode}, {shift}"));
    }
    for h in now["hosts"].as_array().into_iter().flatten() {
        let mark = if h["current"] == true { style("32", "●") } else { "○".into() };
        line(&format!("computer {}", h["index"].as_u64().unwrap_or(0) + 1), format!("{mark} {}", text(&h["name"])));
    }
    let config = &state["config"]["devices"][text(&d["id"])];
    for (setting, value) in config["settings"].as_object().into_iter().flatten().filter(|s| *s.1 != json!([])) {
        line("set", format!("{setting}={value}"));
    }
    println!("  buttons");
    for c in d["controls"].as_array().into_iter().flatten() {
        let key = text(&c["key"]);
        println!("    {key:<14} {:<20} {}", text(&c["name"]), describe(&config["bindings"]["buttons"][key]));
    }
    for p in config["profiles"].as_array().into_iter().flatten() {
        let active = if d["activeProfile"] == p["id"] { style("32", " (now)") } else { String::new() };
        println!("  in {}{active}", text(&p["name"]));
        for (key, action) in p["bindings"]["buttons"].as_object().into_iter().flatten() {
            println!("    {key:<14} {}", describe(action));
        }
    }
}

fn check(ok: bool, text: &str) -> bool {
    println!("{} {text}", if ok { style("32", "✓") } else { style("31", "✗") });
    ok
}

async fn doctor(client: &Client) -> Result<()> {
    let dirs = ["/etc/udev/rules.d", "/usr/lib/udev/rules.d", "/lib/udev/rules.d"];
    let rules = dirs.map(|d| std::path::Path::new(d).join("70-mouse-master.rules")).into_iter().find(|p| p.exists());
    let mut healthy = match rules {
        Some(p) => check(true, &format!("The rules that allow it are there ({}).", p.display())),
        None => check(false, "The rules that allow it are missing. The window asks for them."),
    };
    let state = match client.state().await {
        Ok(state) => state,
        Err(e) => {
            check(false, &e.to_string());
            bail!("Something is missing.");
        }
    };
    check(true, &format!("Version {} runs on {}.", text(&state["agentVersion"]), text(&state["desktop"])));
    if state["followsApps"] == false {
        println!("• This desktop doesn’t tell which app is in front, so a setup for one app does nothing here.");
    }
    healthy &= check(state["permissions"]["hear"] == true, "It may hear every mouse.");
    healthy &= check(state["permissions"]["press"] == true, "It may press keys and buttons.");
    for c in state["conflicts"].as_array().into_iter().flatten() {
        healthy &=
            check(false, &format!("{} runs as well and takes over the same buttons. Quit it.", text(&c["name"])));
    }
    for d in state["devices"].as_array().into_iter().flatten().filter(|d| d["online"] == true) {
        let trouble = d["error"].as_str().map(|e| format!(": {e}")).unwrap_or_default();
        healthy &= check(trouble.is_empty(), &format!("{} ({}){trouble}", name(&state, d), connection(d)));
    }
    if healthy { Ok(()) } else { bail!("Something is missing.") }
}

async fn monitor(client: &Client, motion: bool) -> Result<()> {
    let rule = zbus::MatchRule::builder()
        .msg_type(zbus::message::Type::Signal)
        .sender(BUS_NAME)?
        .interface(INTERFACE)?
        .member("Said")?
        .build();
    let mut said = zbus::MessageStream::for_match_rule(rule, &client.conn, None).await?;
    let mut last = client.say(json!({ "cmd": "hello", "flag": true })).await?["state"].take();
    println!("Listening. Press buttons, hold and move, change the window (Ctrl+C ends it).");
    while let Some(message) = said.next().await {
        let message: Value = serde_json::from_str(&message?.body().deserialize::<String>()?)?;
        let control = text(&message["control"]);
        match text(&message["event"]) {
            "button" => println!("button   {control:<14} {}", if message["pressed"] == true { "down" } else { "up" }),
            "gesture" => println!("gesture  {control:<14} {}", text(&message["gesture"])),
            "motion" if motion => println!("motion   {} {}", message["dx"], message["dy"]),
            "state" => {
                let state = &message["state"];
                if state["activeApp"] != last["activeApp"] {
                    let app = &state["activeApp"];
                    println!("in front {} ({})", text(&app["name"]), text(&app["bundleID"]));
                }
                for d in state["devices"].as_array().into_iter().flatten() {
                    let before = last["devices"].as_array().into_iter().flatten().find(|b| b["id"] == d["id"]);
                    if before != Some(d) {
                        let online = if d["online"] == true { "connected" } else { "not connected" };
                        println!("mouse    {} {online}, battery {}, now {}", name(state, d), battery(d), d["state"]);
                    }
                }
                last = state.clone();
            }
            _ => {}
        }
    }
    Ok(())
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<()> {
    let cli = Cli::parse();
    let conn = zbus::Connection::session().await.context("There is no session bus here.")?;
    let client = Client { conn };
    match cli.command {
        Cmd::Doctor => doctor(&client).await?,
        Cmd::List => {
            let state = client.state().await?;
            for d in state["devices"].as_array().into_iter().flatten() {
                let online = if d["online"] == true { style("32", "●") } else { style("90", "○") };
                println!("{online} {:<24} {:<20} {}", name(&state, d), text(&d["id"]), battery(d));
            }
        }
        Cmd::Info { device, json } => {
            let state = client.state().await?;
            let device = pick(&state, device.as_deref())?;
            if json {
                let config = &state["config"]["devices"][text(&device["id"])];
                println!("{}", serde_json::to_string_pretty(&json!({ "device": device, "config": config }))?)
            } else {
                print_info(&state, device)
            }
        }
        Cmd::Set { device, settings } => {
            let state = client.state().await?;
            let mouse = pick(&state, device.as_deref())?;
            let pairs = settings.iter().map(|s| s.split_once('=').with_context(|| format!("{s:?} isn’t key=value.")));
            let pairs = pairs.collect::<Result<Vec<_>>>()?;
            if let Some((key, _)) = pairs.iter().find(|(key, v)| *v != "null" && cannot(mouse, key)) {
                bail!("{} can’t do that: “{key}”.", name(&state, mouse));
            }
            let change = |config: &mut Value| {
                for (key, v) in &pairs {
                    config["settings"][key] = serde_json::from_str(v).unwrap_or_else(|_| Value::String(v.to_string()));
                }
                Ok(())
            };
            let now = client.change(&state, mouse, change).await?;
            for (key, v) in pairs {
                match &now["settings"][key] {
                    Value::Null if v != "null" => bail!("There is no setting “{key}”."),
                    kept => println!("{key}={kept}"),
                }
            }
        }
        Cmd::Bind { device, profile, control, action } => {
            let state = client.state().await?;
            let mouse = pick(&state, device.as_deref())?;
            let action = parse_action(&state, &action)?;
            let controls = mouse["controls"].as_array().into_iter().flatten().map(|c| text(&c["key"]));
            let controls: Vec<_> = controls.collect();
            // The others are known once they have been pressed.
            if !controls.contains(&control.as_str()) && !control.starts_with("button-") {
                bail!("{} has no “{control}”, but {}.", name(&state, mouse), controls.join(", "));
            }
            let change = |config: &mut Value| {
                bindings(config, profile.as_deref())?["buttons"][&control] = action;
                Ok(())
            };
            let mut now = client.change(&state, mouse, change).await?;
            println!("{control}: {}", describe(&bindings(&mut now, profile.as_deref())?["buttons"][&control]));
        }
        Cmd::Run { device, action } => {
            let state = client.state().await?;
            let mut request = json!({ "cmd": "run-action", "action": parse_action(&state, &action)? });
            if let Some(device) = device {
                request["device"] = pick(&state, Some(&device))?["id"].clone();
            }
            client.say(request).await?;
        }
        Cmd::Actions => {
            let state = client.state().await?;
            for a in actions().iter().filter(|a| works(&state, text(&a["id"]))) {
                println!("{:<26} {}", text(&a["id"]), called(a));
            }
        }
        Cmd::Pause => client.pause(true).await?,
        Cmd::Resume => client.pause(false).await?,
        Cmd::Config => println!("{}", serde_json::to_string_pretty(&client.state().await?["config"])?),
        Cmd::Host { device, host } => {
            let host = host.checked_sub(1).context("The first computer is 1.")?;
            let state = client.state().await?;
            let device = &pick(&state, device.as_deref())?["id"];
            client.say(json!({ "cmd": "switch-host", "device": device, "host": host })).await?;
        }
        Cmd::Update { install } => {
            println!("{}", text(&client.say(json!({ "cmd": "check-updates" })).await?["text"]));
            if install {
                println!("{}", text(&client.say(json!({ "cmd": "install-update" })).await?["text"]));
            }
        }
        Cmd::Monitor { motion } => monitor(&client, motion).await?,
    }
    Ok(())
}
