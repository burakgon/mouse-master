//! Mouse Master service.

mod actions;
mod apps;
mod config;
mod conflicts;
mod contract;
mod dbus;
mod devices;
mod env;
mod gestures;
mod hyprland;
mod input;
mod memory;
mod notify;
mod service;
mod session;
mod thumbwheel;
mod touchpad;
mod tray;
mod updates;
mod window;
mod x11;

#[cfg(test)]
mod tests;

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context, Result, bail};
use clap::Parser;
use evdev::KeyCode;
use tokio::sync::{Notify, broadcast, mpsc, watch};
use tracing::{info, warn};
use tracing_subscriber::EnvFilter;

use crate::devices::ear::Puppet;
use crate::devices::mice::{self, Change, Facts, MouseNode};
use crate::devices::{DaemonEvent, DeviceMsg, Shared};
use crate::input::InputSink;
use crate::memory::Memory;
use crate::updates::Updates;
use crate::window::ActiveApp;

#[derive(Parser, Debug)]
#[command(name = "mouse-masterd", version = memory::VERSION, about = "Mouse Master background service")]
struct Args {
    /// Configuration file (default: $XDG_CONFIG_HOME/mouse-master/config.toml).
    #[arg(long)]
    config: Option<PathBuf>,
    /// More logging (-v debug, -vv trace).
    #[arg(short, long, action = clap::ArgAction::Count)]
    verbose: u8,
    /// Use simulated devices instead of real hardware (for trying the app and screenshots).
    /// Actions are logged instead of performed.
    #[arg(long)]
    demo: bool,
    /// With --demo: keep pressing buttons and drawing gestures (for recordings).
    #[arg(long, hide = true)]
    showcase: bool,
}

fn main() -> Result<()> {
    let args = Args::parse();
    let default_level = match args.verbose {
        0 => "info,zbus=warn",
        1 => "debug,zbus=warn",
        _ => "trace,zbus=info",
    };
    let filter = EnvFilter::try_from_env("MOUSE_MASTER_LOG").unwrap_or_else(|_| EnvFilter::new(default_level));
    // systemd adds its own timestamps.
    let under_systemd = std::env::var_os("JOURNAL_STREAM").is_some();
    let builder = tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_target(args.verbose > 0)
        .with_ansi(std::io::IsTerminal::is_terminal(&std::io::stdout()));
    if under_systemd {
        builder.without_time().init()
    } else {
        builder.init()
    }

    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .thread_name("mouse-masterd")
        .build()?;
    let ended = runtime.block_on(run(args));
    // Dropping it would wait for whatever still asks GitHub, for as long as that takes.
    runtime.shutdown_background();
    ended
}

async fn run(args: Args) -> Result<()> {
    info!("Mouse Master {} starting", memory::VERSION);
    let (config_path, memory_path) = match (args.config, args.demo) {
        (Some(path), _) => (path.clone(), path.with_extension("state.json")),
        (None, true) => {
            (env::runtime_dir().join("mouse-master-demo.toml"), env::runtime_dir().join("mouse-master-demo.json"))
        }
        (None, false) => (config::config_path(), memory::path()),
    };
    let memory = Memory::open(memory_path, &config_path);
    let config = config::ConfigStore::open(config_path.clone());
    info!("configuration: {}", config_path.display());

    let lazy = (!args.demo).then(input::LazyInput::new);
    let input = lazy.clone().map(|i| i as input::SharedInput);

    let (window_tx, window_rx) = watch::channel(ActiveApp::default());
    // With something to serve from the start it listens before anybody can see its name. Otherwise the first call could
    // get lost.
    let tracker = dbus::TrackerIface { app_tx: window_tx.clone() };
    let conn = zbus::connection::Builder::session()?.serve_at(dbus::OBJECT_PATH, tracker)?.build().await;
    let conn = conn.context("connecting to the session bus")?;
    let (desktop_tx, desktop_rx) = watch::channel(env::detect(&conn).await);
    let (app_tx, app_rx) = watch::channel(ActiveApp::default());
    let (follows_tx, follows_rx) = watch::channel(true);
    let (present_tx, present_rx) = watch::channel(true);
    let (events_tx, _) = broadcast::channel(512);

    // Trying it out doesn't replace what is really there, unless that is what is tried out.
    let is_real = !args.demo || std::env::var_os("MOUSE_MASTER_FEED").is_some();
    let place = is_real.then(mouse_master_update::place).flatten();
    // In demo mode nothing is sent to the desktop.
    let action_conn = (!args.demo).then(|| conn.clone());
    let executor = actions::exec::Executor::new(input.clone(), action_conn, desktop_rx.clone());
    let notifier = notify::Notifier::new(Some(conn.clone()), desktop_rx.clone());
    let shared = Arc::new(Shared {
        config: config.clone(),
        executor,
        notifier,
        registry: Default::default(),
        claims: Default::default(),
        events: events_tx.clone(),
        active_app: app_rx.clone(),
        follows_apps: follows_rx.clone(),
        present: present_rx,
        clients: Default::default(),
        monitoring: Default::default(),
        conflicts: Default::default(),
        denied: Default::default(),
        down: Default::default(),
        updates: Updates::new(place, memory.waits().map(|w| w.version)),
        memory,
        quit: Notify::new(),
    });
    for mouse in shared.memory.devices() {
        shared.registry.remember(mouse);
    }
    if let Some(lazy) = lazy.filter(|i| !i.available()) {
        let shared = shared.clone();
        tokio::spawn(async move {
            lazy.keep_trying().await;
            shared.emit(DaemonEvent::Changed);
        });
    }

    let daemon = dbus::DaemonIface { shared: shared.clone(), turns: Default::default() };
    conn.object_server().at(dbus::OBJECT_PATH, daemon).await?;
    let reply = conn
        .request_name_with_flags(dbus::BUS_NAME, zbus::fdo::RequestNameFlags::DoNotQueue.into())
        .await
        .context("requesting the bus name")?;
    if reply != zbus::fdo::RequestNameReply::PrimaryOwner {
        bail!("another instance of mouse-masterd is already running");
    }

    tokio::spawn(dbus::tell(conn.clone(), shared.clone()));
    tokio::spawn(memory::keep(shared.clone()));
    tokio::spawn(conflicts::watch(shared.clone()));
    tokio::spawn(tray::run(shared.clone(), conn.clone()));
    tokio::spawn(updates::run(shared.clone()));
    if let Some(before) = &shared.memory.updated_from {
        info!("an update: {before} ran here before");
        shared.osd(format!("Updated to {}", memory::VERSION));
    }
    tokio::spawn(window::run(conn.clone(), desktop_tx, window_tx, Arc::new(follows_tx)));
    tokio::spawn(window::name(window_rx, app_tx));
    {
        // The desktop and the app in front are part of the state.
        let (shared, mut app, mut desktop, mut follows) = (shared.clone(), app_rx, desktop_rx.clone(), follows_rx);
        tokio::spawn(async move {
            while tokio::select! {
                r = app.changed() => r,
                r = desktop.changed() => r,
                r = follows.changed() => r,
            }
            .is_ok()
            {
                shared.emit(DaemonEvent::Changed);
            }
        });
    }
    if !args.demo {
        tokio::spawn(session::run(present_tx));
    }
    // They are there for as long as this is.
    let mut _simulations: Vec<Box<dyn std::any::Any + Send>> = Vec::new();
    if args.demo {
        use hidpp::sim::{DeviceSpec, Topology};
        info!("demo mode: using simulated devices");
        let master = devices::node::spawn_sim(shared.clone(), Topology::Direct(DeviceSpec::mx_master_3s()))?;
        let receiver =
            Topology::Receiver { kind: hidpp::receiver::ReceiverKind::Bolt, devices: vec![DeviceSpec::mx_master_4()] };
        _simulations.push(Box::new(devices::node::spawn_sim(shared.clone(), receiver)?));
        let facts = Facts {
            vendor: 0x1BCF,
            product: 0x0053,
            name: "USB Optical Mouse".into(),
            maker: Some("Trust".into()),
            ..Default::default()
        };
        let (plugs, plugged_in) = mpsc::unbounded_channel();
        let (ordinary, puppet) = MouseNode::puppet(facts, 5);
        let _ = plugs.send(Change::Here(ordinary));
        tokio::spawn(mice::follow(shared.clone(), plugged_in));
        if args.showcase {
            tokio::spawn(showcase(master.clone(), puppet));
        }
        _simulations.push(Box::new((master, plugs)));
    } else {
        tokio::spawn(devices::node::run(shared.clone()));
        tokio::spawn(devices::mice::run(shared.clone()));
    }

    let asked = tokio::select! {
        _ = wait_for_exit() => false,
        _ = shared.quit.notified() => true,
    };
    info!("shutting down");
    let is_kde = *desktop_rx.borrow() == env::Desktop::Kde;
    let leave = async {
        if asked {
            // Whoever has asked for it still gets an answer.
            tokio::time::sleep(Duration::from_millis(50)).await;
            dbus::close_window(&conn).await;
        }
        // Give every device a chance to restore its native behaviour.
        let mut acks = Vec::new();
        for mailbox in shared.registry.mailboxes() {
            let (tx, rx) = tokio::sync::oneshot::channel();
            if mailbox.send(DeviceMsg::Stop(tx)).is_ok() {
                acks.push(rx);
            }
        }
        let script = async {
            if is_kde {
                window::kwin_unload_script(&conn).await;
            }
        };
        tokio::join!(futures::future::join_all(acks), script);
    };
    // Whoever logs out doesn't wait for any of them.
    if tokio::time::timeout(Duration::from_secs(5), leave).await.is_err() {
        warn!("not everything could be given back in time");
    }
    if let Some(input) = &input {
        input.release_all();
    }
    config.flush();
    shared.memory.save(&shared);
    Ok(())
}

/// Scripted input on the simulated MX Master 3S and the ordinary mouse: gestures, then a few buttons, in a loop.
async fn showcase(sim: hidpp::sim::SimHandle, ordinary: Puppet) {
    const SLOT: u8 = 0xFF;
    const GESTURE: u16 = 0x00C3;
    const STEPS: usize = 24;
    let pause = |ms| tokio::time::sleep(Duration::from_millis(ms));
    pause(1500).await;
    loop {
        // About 11 mm at 1000 DPI in each direction, with a slight curve like a real hand.
        for (dx, dy) in [(0.0f32, -440.0f32), (-440.0, 0.0), (440.0, 0.0), (0.0, 440.0)] {
            sim.press(SLOT, &[GESTURE]);
            pause(250).await;
            sim.motion(SLOT, 0, 0);
            for i in 0..STEPS {
                let t = i as f32 / STEPS as f32;
                let bend = (t * std::f32::consts::PI).cos() * 4.0;
                let (sx, sy) = (dx / STEPS as f32, dy / STEPS as f32);
                sim.motion(
                    SLOT,
                    (sx + bend * (dy != 0.0) as i32 as f32) as i16,
                    (sy + bend * (dx != 0.0) as i32 as f32) as i16,
                );
                pause(20).await;
            }
            pause(250).await;
            sim.release_all(SLOT);
            pause(1300).await;
        }
        for cid in [0x0053u16, 0x0056, 0x0052, 0x00C4] {
            sim.press(SLOT, &[cid]);
            pause(350).await;
            sim.release_all(SLOT);
            pause(450).await;
        }
        ordinary.button(KeyCode::BTN_RIGHT, true);
        for _ in 0..STEPS {
            ordinary.moves(0, -18);
            pause(20).await;
        }
        ordinary.button(KeyCode::BTN_RIGHT, false);
        pause(1300).await;
        for code in [KeyCode::BTN_SIDE, KeyCode::BTN_EXTRA, KeyCode::BTN_FORWARD] {
            ordinary.button(code, true);
            pause(350).await;
            ordinary.button(code, false);
            pause(450).await;
        }
        pause(800).await;
    }
}

async fn wait_for_exit() {
    use tokio::signal::unix::{SignalKind, signal};
    let mut term = signal(SignalKind::terminate()).expect("SIGTERM handler");
    let mut int = signal(SignalKind::interrupt()).expect("SIGINT handler");
    let mut hup = signal(SignalKind::hangup()).expect("SIGHUP handler");
    tokio::select! {
        _ = term.recv() => {},
        _ = int.recv() => {},
        _ = hup.recv() => {},
    }
}
