//! Files that somebody chooses, in the way that every program of this desktop asks for them: through its portal. Where
//! there is none, GTK asks.

use std::{cell::Cell, collections::HashMap, env, fs, path::PathBuf, rc::Rc};

use futures_util::StreamExt;
use gtk::{gio, glib, prelude::*};
use tauri::WebviewWindow;
use tokio::sync::oneshot;
use zbus::{
    Connection, MatchRule, MessageStream,
    message::Type,
    zvariant::{OwnedValue, Value},
};

use crate::window::on_main;

/// Settings are far smaller.
const MOST: u64 = 8 << 20;

pub async fn pick(window: &WebviewWindow, what: &str) -> Option<String> {
    let title = if what == "app" { "Choose an App" } else { "Choose a File" };
    Some(choose(window, title, None).await?.to_string_lossy().into_owned())
}

/// `false`: nobody has chosen a place, which isn't a mistake.
pub async fn save(window: &WebviewWindow, name: &str, text: &str) -> Result<bool, String> {
    let Some(file) = choose(window, "Save", Some(name)).await else { return Ok(false) };
    fs::write(file, text).map(|()| true).map_err(|e| format!("It can’t be written there: {e}."))
}

pub async fn open(window: &WebviewWindow) -> Result<Option<String>, String> {
    let Some(file) = choose(window, "Open", None).await else { return Ok(None) };
    let failed = |e| format!("It can’t be read: {e}.");
    if fs::metadata(&file).map_err(failed)?.len() > MOST {
        return Err("That file is too large to be settings.".into());
    }
    fs::read_to_string(file).map(Some).map_err(failed)
}

/// `name`: a new file, called this at first.
async fn choose(window: &WebviewWindow, title: &'static str, name: Option<&str>) -> Option<PathBuf> {
    match through_the_portal(title, name).await {
        Ok(file) => file,
        Err(_) => through_gtk(window, title, name.map(String::from)).await,
    }
}

async fn through_the_portal(title: &str, name: Option<&str>) -> zbus::Result<Option<PathBuf>> {
    const DESK: &str = "org.freedesktop.portal.Desktop";
    let bus = Connection::session().await?;
    // The answer comes from a place that is known before, so that it can't be missed.
    let token = "mouse_master";
    let me = bus.unique_name().map(|n| n.trim_start_matches(':').replace('.', "_")).unwrap_or_default();
    let answer = MatchRule::builder()
        .msg_type(Type::Signal)
        .interface("org.freedesktop.portal.Request")?
        .member("Response")?
        .path(format!("/org/freedesktop/portal/desktop/request/{me}/{token}"))?
        .build();
    let mut answers = MessageStream::for_match_rule(answer, &bus, None).await?;
    let mut options = HashMap::from([("handle_token", Value::from(token))]);
    options.extend(name.map(|n| ("current_name", Value::from(n))));
    let what = if name.is_some() { "SaveFile" } else { "OpenFile" };
    let place = "/org/freedesktop/portal/desktop";
    bus.call_method(Some(DESK), place, Some("org.freedesktop.portal.FileChooser"), what, &("", title, options)).await?;
    let Some(answer) = answers.next().await else { return Ok(None) };
    let (_, mut told): (u32, HashMap<String, OwnedValue>) = answer?.body().deserialize()?;
    let files = told.remove("uris").and_then(|v| Vec::<String>::try_from(v).ok()).unwrap_or_default();
    Ok(files.first().and_then(|uri| gio::File::for_uri(uri).path()))
}

async fn through_gtk(window: &WebviewWindow, title: &'static str, name: Option<String>) -> Option<PathBuf> {
    let (tx, rx) = oneshot::channel();
    let parent = window.clone();
    on_main(window, move || {
        let (action, does) = if name.is_some() {
            (gtk::FileChooserAction::Save, "Save")
        } else {
            (gtk::FileChooserAction::Open, "Open")
        };
        let asks = gtk::FileChooserDialog::new(Some(title), parent.gtk_window().ok().as_ref(), action);
        asks.add_buttons(&[("Cancel", gtk::ResponseType::Cancel), (does, gtk::ResponseType::Accept)]);
        asks.set_modal(true);
        asks.set_do_overwrite_confirmation(true);
        // It would begin where this runs, and nobody keeps anything there.
        asks.set_current_folder(glib::home_dir());
        let _ = env::current_dir().map(|here| asks.remove_shortcut_folder(here));
        if let Some(name) = name {
            asks.set_current_name(&name);
        }
        let tx = Rc::new(Cell::new(Some(tx)));
        asks.connect_response(move |asks, answer| {
            let file = (answer == gtk::ResponseType::Accept).then(|| asks.filename()).flatten();
            tx.take().map(|tx| tx.send(file));
            // SAFETY: nobody else has it.
            unsafe { asks.destroy() };
        });
        asks.present();
    })
    .await?;
    rx.await.ok().flatten()
}
