//! The window of Mouse Master on Linux. It shows the same page as on a Mac (`ui/`), hands what that asks for on to the
//! service, and answers what only the program of the window can (`contract/`).

mod agent;
mod apps;
mod files;
mod graphics;
mod title;
mod window;

use std::{fs, os::fd::BorrowedFd, sync::Arc};

use gtk::glib;
use serde_json::{Value, json};
use tauri::{Manager, State, WebviewWindow, ipc::Response};

use crate::agent::Agent;

fn main() {
    // SAFETY: nothing else runs yet.
    unsafe { graphics::draw_well() };
    keep_to_itself();
    // What the desktop finds the entry in the menu by, with its name and its icon: the class of the window on X11, and
    // the id of the app on Wayland.
    glib::set_prgname(Some(start::ID));
    glib::set_application_name("Mouse Master");
    let args: Vec<String> = std::env::args().skip(1).collect();
    let show = args.iter().position(|a| a == "--show").and_then(|i| args.get(i + 1)).cloned();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![say])
        .setup(|app| {
            let window = window::open(app.handle(), show)?;
            let agent = Arc::new(Agent::new(window.clone()));
            app.manage(agent.clone());
            tauri::async_runtime::spawn(agent.begin());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("no window can be opened here");
}

/// The file stays mounted until nobody has a certain pipe open any more. Programs that are started from here, and may
/// stay longer, don't get it.
fn keep_to_itself() {
    let Ok(open) = fs::read_dir("/proc/self/fd") else { return };
    let open: Vec<i32> =
        open.flatten().filter_map(|f| f.file_name().to_str()?.parse().ok()).filter(|fd| *fd > 2).collect();
    for fd in open {
        // SAFETY: at worst it is the one the folder was read with, which is closed by now. That is only an error.
        let _ = rustix::io::fcntl_setfd(unsafe { BorrowedFd::borrow_raw(fd) }, rustix::io::FdFlags::CLOEXEC);
    }
}

/// Everything the page asks for: a `Request` or a `HostRequest` of `contract/types.ts`. The answer is a `Reply`.
#[tauri::command]
async fn say(request: Value, window: WebviewWindow, agent: State<'_, Arc<Agent>>) -> Result<Response, ()> {
    let text = |key: &str| request[key].as_str().unwrap_or_default().to_string();
    let flag = request["flag"] == true;
    let done = |result: Result<(), String>| match result {
        Ok(()) => json!({ "ok": true }),
        Err(e) => json!({ "ok": false, "error": e }),
    };
    // Somebody may have chosen nothing.
    let told = |text: Option<String>| json!({ "ok": true, "text": text });
    let reply = match request["cmd"].as_str().unwrap_or_default() {
        "ready" => {
            window::is_ready(&window);
            done(Ok(()))
        }
        "set-start" => done(agent.at_login(flag).await),
        "open-url" => done(window::browse(&window, text("name")).await),
        "apps" => told(apps::all().await),
        "icon" => match apps::icon(&window, text("name")).await {
            Some(url) => told(Some(url)),
            None => done(Err("It has no icon.".into())),
        },
        "pick" => told(files::pick(&window, &text("name")).await),
        "save" => done(files::save(&window, &text("name"), &text("text")).await),
        "open" => match files::open(&window).await {
            Ok(text) => told(text),
            Err(e) => done(Err(e)),
        },
        "record" | "shortcuts" => json!({ "ok": false }),
        "drag" => done(window.start_dragging().map_err(|e| e.to_string())),
        "zoom" => done(window::zoom(&window).map_err(|e| e.to_string())),
        _ => return Ok(Response::new(agent.ask(request).await)),
    };
    Ok(Response::new(reply.to_string()))
}
