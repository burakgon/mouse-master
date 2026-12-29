//! The apps of this computer, as its menu has them, and their icons.

use std::{
    collections::HashSet,
    env, fs,
    path::{Path, PathBuf},
};

use base64::{Engine, engine::general_purpose::STANDARD};
use gtk::{gdk_pixbuf::Pixbuf, prelude::*};
use tauri::WebviewWindow;

use crate::window::on_main;

const SIZE: i32 = 128;
/// A picture that is larger is made smaller first.
const MOST: u64 = 200 << 10;

/// `AppInfo[]` as text.
pub async fn all() -> Option<String> {
    tauri::async_runtime::spawn_blocking(|| {
        let desktop = env::var("XDG_CURRENT_DESKTOP").unwrap_or_default();
        let languages = languages();
        let mut apps: Vec<(String, String)> = entries(&folders())
            .filter(|(_, e)| e.is_in_the_menu(&desktop))
            .filter_map(|(id, e)| Some((id, e.name(&languages)?)))
            .collect();
        apps.sort_by_cached_key(|(_, name)| name.to_lowercase());
        apps.dedup_by(|a, b| a.1 == b.1 && a.0.eq_ignore_ascii_case(&b.0));
        let apps: Vec<_> = apps.into_iter().map(|(id, name)| serde_json::json!({ "id": id, "name": name })).collect();
        serde_json::Value::from(apps).to_string()
    })
    .await
    .ok()
}

/// As a data URL. `id`: of its desktop file, or how its windows are called.
pub async fn icon(window: &WebviewWindow, id: String) -> Option<String> {
    use tauri::async_runtime::spawn_blocking;
    let named = spawn_blocking(move || find(&id, &folders()).and_then(|e| e.get("Icon"))).await.ok()??;
    let file = if Path::new(&named).is_absolute() {
        PathBuf::from(named)
    } else {
        on_main(window, move || {
            let theme = gtk::IconTheme::default()?;
            let name = [".png", ".svg", ".xpm"].iter().find_map(|e| named.strip_suffix(e)).unwrap_or(&named);
            // The page draws those by itself, whether GTK could or not.
            theme.lookup_icon(name, SIZE, gtk::IconLookupFlags::FORCE_SVG)?.filename()
        })
        .await??
    };
    spawn_blocking(move || picture(&file)).await.ok()?
}

fn picture(file: &Path) -> Option<String> {
    let kind = match file.extension()?.to_str()? {
        "svg" => "svg+xml",
        "png" => "png",
        _ => "",
    };
    let bytes = if kind.is_empty() || fs::metadata(file).ok()?.len() > MOST {
        // Nothing of GTK's is needed for this, so it may be done on any thread.
        return Some(url(
            "png",
            &Pixbuf::from_file_at_scale(file, SIZE, SIZE, true).ok()?.save_to_bufferv("png", &[]).ok()?,
        ));
    } else {
        fs::read(file).ok()?
    };
    Some(url(kind, &bytes))
}

fn url(kind: &str, bytes: &[u8]) -> String {
    format!("data:image/{kind};base64,{}", STANDARD.encode(bytes))
}

/// What is in `[Desktop Entry]`.
struct Entry(String);

impl Entry {
    fn read(file: &Path) -> Option<Entry> {
        let text = fs::read_to_string(file).ok()?;
        let own = text
            .split("\n[")
            .find_map(|part| part.trim_start_matches(['[', '\u{feff}']).strip_prefix("Desktop Entry]"))?;
        Some(Entry(own.to_string()))
    }

    fn get(&self, key: &str) -> Option<String> {
        let mut pairs = self.0.lines().filter_map(|l| l.split_once('='));
        pairs.find(|(k, _)| k.trim() == key).map(|(_, v)| v.trim().to_string()).filter(|v| !v.is_empty())
    }

    fn is(&self, key: &str) -> bool {
        self.get(key).as_deref() == Some("true")
    }

    fn name(&self, languages: &[String]) -> Option<String> {
        languages.iter().find_map(|l| self.get(&format!("Name[{l}]"))).or_else(|| self.get("Name"))
    }

    /// What runs in a terminal has the window of the terminal.
    fn is_in_the_menu(&self, desktop: &str) -> bool {
        let has = |key: &str| {
            self.get(key).map(|list| desktop.split(':').any(|d| list.split(';').any(|l| l.eq_ignore_ascii_case(d))))
        };
        self.get("Type").as_deref() == Some("Application")
            && !["NoDisplay", "Hidden", "Terminal"].iter().any(|key| self.is(key))
            && has("OnlyShowIn") != Some(false)
            && has("NotShowIn") != Some(true)
    }
}

/// Where the menu has its entries from, the first counts most.
fn folders() -> Vec<PathBuf> {
    let home = PathBuf::from(env::var_os("HOME").unwrap_or_default());
    let own = env::var_os("XDG_DATA_HOME").map_or_else(|| home.join(".local/share"), PathBuf::from);
    let shared =
        env::var_os("XDG_DATA_DIRS").filter(|d| !d.is_empty()).unwrap_or_else(|| "/usr/local/share:/usr/share".into());
    let ours = env::var_os("APPDIR").map(PathBuf::from);
    let mut all = vec![own.clone()];
    all.extend(env::split_paths(&shared).filter(|p| ours.as_ref().is_none_or(|o| !p.starts_with(o))));
    // Not every desktop says so.
    all.extend([
        own.join("flatpak/exports/share"),
        "/var/lib/flatpak/exports/share".into(),
        "/var/lib/snapd/desktop".into(),
    ]);
    all.into_iter().map(|p| p.join("applications")).collect()
}

fn entries(folders: &[PathBuf]) -> impl Iterator<Item = (String, Entry)> {
    let mut seen = HashSet::new();
    let files = folders.iter().flat_map(|dir| files(dir, ""));
    files.filter_map(move |(id, file)| {
        // The first folder that has it counts, also when it only says that there is none.
        let entry = seen.insert(id.clone()).then(|| Entry::read(&file))??;
        (!entry.is("Hidden")).then_some((id, entry))
    })
}

/// `kde4/okular.desktop` has the id `kde4-okular`.
fn files(dir: &Path, before: &str) -> Vec<(String, PathBuf)> {
    let mut all = Vec::new();
    for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
        let (path, name) = (entry.path(), entry.file_name().to_string_lossy().into_owned());
        if let Some(id) = name.strip_suffix(".desktop") {
            all.push((format!("{before}{id}"), path));
        } else if before.len() < 40 && path.is_dir() {
            all.extend(files(&path, &format!("{before}{name}-")));
        }
    }
    all
}

/// The one that fits best to what a window says it is.
fn find(id: &str, folders: &[PathBuf]) -> Option<Entry> {
    let id = id.trim().trim_end_matches(".desktop").to_lowercase();
    let last = |name: &str| name.rsplit('.').next().unwrap_or_default().to_string();
    let fit = |(stem, entry): &(String, Entry)| {
        let stem = stem.to_lowercase();
        let own = if stem == id {
            0
        } else if entry.get("StartupWMClass").is_some_and(|c| c.to_lowercase() == id) {
            1
        // Snaps are called after the package and the app in it.
        } else if stem.split_once('_').is_some_and(|(_, app)| app == id) || last(&stem) == id || last(&id) == stem {
            2
        } else {
            return None;
        };
        // Those that only open links are called like the app itself.
        Some(own + if entry.is("NoDisplay") { 4 } else { 0 })
    };
    entries(folders).filter_map(|e| Some((fit(&e)?, e.1))).min_by_key(|(fit, _)| *fit).map(|(_, e)| e)
}

/// What to look for in `Name[…]`, the best first: "sr_RS.UTF-8@latin" → sr_RS@latin, sr_RS, sr@latin, sr.
fn languages() -> Vec<String> {
    let set = |name: &str| env::var(name).ok().filter(|v| !v.is_empty());
    let locale = set("LC_ALL").or_else(|| set("LC_MESSAGES")).or_else(|| set("LANG")).unwrap_or_default();
    let (rest, variant) = locale.split_once('@').map_or((&locale[..], None), |(r, v)| (r, Some(v)));
    let place = rest.split('.').next().unwrap_or_default();
    let language = place.split('_').next().unwrap_or_default();
    let names = [place, language].into_iter().filter(|n| !["", "C", "POSIX"].contains(n));
    names.flat_map(|n| variant.map(|v| format!("{n}@{v}")).into_iter().chain([n.to_string()])).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_apps_by_what_their_windows_say() {
        let dir = tempfile();
        let write = |name: &str, text: &str| {
            let file = dir.join(name);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, text).unwrap();
        };
        write(
            "org.mozilla.firefox.desktop",
            "[Desktop Entry]\nType=Application\nName=Firefox\nName[tr]=Ateş Tilkisi\nIcon=firefox\n\n[Desktop Action new]\nName=New Window\nIcon=other\n",
        );
        write(
            "code.desktop",
            "[Desktop Entry]\nType=Application\nName=Visual Studio Code\nIcon=vscode\nStartupWMClass=Code\n",
        );
        write(
            "code-url-handler.desktop",
            "[Desktop Entry]\nType=Application\nName=Code - URL Handler\nIcon=url\nNoDisplay=true\nStartupWMClass=Code\n",
        );
        write("kde4/okular.desktop", "[Desktop Entry]\nType=Application\nName=Okular\nIcon=okular\nOnlyShowIn=KDE;\n");
        write("htop.desktop", "[Desktop Entry]\nType=Application\nName=htop\nTerminal=true\n");
        let folders = [dir.clone()];
        let icon = |id: &str| find(id, &folders).and_then(|e| e.get("Icon"));
        assert_eq!(icon("firefox").as_deref(), Some("firefox"));
        assert_eq!(icon("org.mozilla.firefox.desktop").as_deref(), Some("firefox"));
        assert_eq!(icon("Code").as_deref(), Some("vscode"));
        assert_eq!(icon("nobody"), None);
        let menu = |desktop: &str| {
            let mut ids: Vec<_> =
                entries(&folders).filter(|(_, e)| e.is_in_the_menu(desktop)).map(|(id, _)| id).collect();
            ids.sort();
            ids
        };
        assert_eq!(menu("KDE"), ["code", "kde4-okular", "org.mozilla.firefox"]);
        assert_eq!(menu("ubuntu:GNOME"), ["code", "org.mozilla.firefox"]);
        let name = find("firefox", &folders).unwrap().name(&["tr_TR".into(), "tr".into()]);
        assert_eq!(name.as_deref(), Some("Ateş Tilkisi"));
        fs::remove_dir_all(dir).unwrap();
    }

    fn tempfile() -> PathBuf {
        let dir = env::temp_dir().join(format!("mouse-master-apps-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }
}
