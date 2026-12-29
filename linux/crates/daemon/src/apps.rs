//! What apps are called: their desktop files say it.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::env;
use crate::window::ActiveApp;

/// The value of a key in the `[Desktop Entry]` section.
pub fn entry(text: &str, key: &str) -> Option<String> {
    let section = text.lines().map(str::trim).skip_while(|l| *l != "[Desktop Entry]").skip(1);
    let mut lines = section.take_while(|l| !l.starts_with('['));
    lines.find_map(|l| Some(l.strip_prefix(key)?.trim_start().strip_prefix('=')?.trim().to_string()))
}

fn id_of(file: &Path) -> Option<String> {
    Some(file.file_stem()?.to_str()?.to_string())
}

/// The desktop file of a window: called like the app, or it says that windows of this class are its own.
fn file_of(app: &ActiveApp) -> Option<PathBuf> {
    let named = [&app.desktop_file, &app.app_id].into_iter().filter(|n| !n.is_empty());
    let found = named.flat_map(|n| [n.clone(), n.to_lowercase()]).find_map(|n| env::find_desktop_file(&n));
    if found.is_some() || app.app_id.is_empty() {
        return found;
    }
    let files = env::application_dirs().into_iter().filter_map(|d| std::fs::read_dir(d).ok()).flatten().flatten();
    files.map(|f| f.path()).filter(|p| p.extension().is_some_and(|e| e == "desktop")).find(|p| {
        let class = std::fs::read_to_string(p).ok().and_then(|text| entry(&text, "StartupWMClass"));
        class.is_some_and(|c| c.eq_ignore_ascii_case(&app.app_id))
    })
}

/// Finds out what the app in front is called. Looks only once for each.
#[derive(Default)]
pub struct Apps(HashMap<(String, String), (String, String)>);

impl Apps {
    /// Fills in the desktop file and the name. Reads files.
    pub fn name(&mut self, mut app: ActiveApp) -> ActiveApp {
        let key = (app.app_id.clone(), app.desktop_file.clone());
        let (file, name) = self.0.entry(key).or_insert_with(|| {
            let known = file_of(&app).and_then(|p| {
                let name = entry(&std::fs::read_to_string(&p).ok()?, "Name")?;
                Some((id_of(&p)?, name))
            });
            known.unwrap_or_else(|| (app.desktop_file.clone(), plain_name(&app.app_id)))
        });
        app.desktop_file = file.clone();
        app.name = name.clone();
        app
    }
}

/// `org.gnome.Nautilus` → `Nautilus`, `kitty` → `Kitty`.
fn plain_name(app_id: &str) -> String {
    let last = app_id.rsplit('.').find(|p| !p.is_empty()).unwrap_or_default();
    let mut chars = last.chars();
    chars.next().map(|c| c.to_uppercase().chain(chars).collect()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn entries_and_names() {
        let text = "[Desktop Action new]\nName=New\n[Desktop Entry]\nName[de]=Feuerfuchs\nName = Firefox\nExec=x\n\n[Other]\nStartupWMClass=no\n";
        assert_eq!(entry(text, "Name").as_deref(), Some("Firefox"));
        assert_eq!(entry(text, "StartupWMClass"), None);
        assert_eq!(plain_name("org.gnome.Nautilus"), "Nautilus");
        assert_eq!(plain_name("kitty"), "Kitty");
    }
}
