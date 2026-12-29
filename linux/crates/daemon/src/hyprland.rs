//! Hyprland IPC: requests over `.socket.sock` and events from `.socket2.sock`.
//!
//! It has two languages. Since 0.55 the configuration can be written in Lua, and then a dispatcher has to be asked for in
//! Lua as well; versions before that, and configurations of before, only know the old names.

use std::io;
use std::path::PathBuf;

use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::UnixStream;

use crate::actions::catalog::DesktopOp;
use crate::env::runtime_dir;

#[derive(Debug, Clone)]
pub struct Instance {
    dir: PathBuf,
}

impl Instance {
    /// Finds the running Hyprland instance: the one named by
    /// `HYPRLAND_INSTANCE_SIGNATURE`, otherwise the most recent instance
    /// directory whose request socket exists.
    pub fn find() -> Option<Instance> {
        let bases = [runtime_dir().join("hypr"), PathBuf::from("/tmp/hypr")];
        if let Ok(sig) = std::env::var("HYPRLAND_INSTANCE_SIGNATURE") {
            for base in &bases {
                let dir = base.join(&sig);
                if dir.join(".socket.sock").exists() {
                    return Some(Instance { dir });
                }
            }
        }
        let mut candidates: Vec<(std::time::SystemTime, PathBuf)> = Vec::new();
        for base in &bases {
            let Ok(entries) = std::fs::read_dir(base) else { continue };
            for entry in entries.flatten() {
                let dir = entry.path();
                let sock = dir.join(".socket.sock");
                if let Ok(meta) = std::fs::metadata(&sock) {
                    // A stale socket file cannot be connected to; check cheaply.
                    if std::os::unix::net::UnixStream::connect(&sock).is_ok() {
                        candidates.push((meta.modified().unwrap_or(std::time::UNIX_EPOCH), dir));
                    }
                }
            }
        }
        candidates.sort();
        candidates.pop().map(|(_, dir)| Instance { dir })
    }

    /// Sends a request (e.g. `dispatch workspace e+1` or `j/activewindow`) and returns the reply.
    pub async fn request(&self, command: &str) -> io::Result<String> {
        let mut stream = UnixStream::connect(self.dir.join(".socket.sock")).await?;
        stream.write_all(command.as_bytes()).await?;
        let mut reply = String::new();
        stream.read_to_string(&mut reply).await?;
        Ok(reply)
    }

    /// Asks for something in Lua, and if that isn't understood as the dispatcher that it was `before`.
    pub async fn dispatch(&self, lua: &str, before: &str) -> io::Result<()> {
        let Err(e) = self.ask(&format!("eval {lua}")).await else { return Ok(()) };
        self.ask(&format!("dispatch {before}")).await.map_err(|and| io::Error::other(format!("{e}; {and}")))
    }

    async fn ask(&self, request: &str) -> io::Result<()> {
        let reply = self.request(request).await?;
        if reply.trim() == "ok" { Ok(()) } else { Err(io::Error::other(reply.trim().to_string())) }
    }

    /// Starts a program: with the right environment, and the rules for its window apply.
    pub async fn exec(&self, command: &str) -> io::Result<()> {
        let lua = format!("hl.dispatch(hl.dsp.exec_cmd({}))", quote(command));
        self.dispatch(&lua, &format!("exec {command}")).await
    }

    /// Opens the event socket; returns a line reader of `event>>data` lines.
    pub async fn events(&self) -> io::Result<tokio::io::Lines<BufReader<UnixStream>>> {
        let stream = UnixStream::connect(self.dir.join(".socket2.sock")).await?;
        Ok(BufReader::new(stream).lines())
    }
}

/// How something is asked for, in Lua and as it was before.
pub fn action(op: DesktopOp) -> Option<(&'static str, &'static str)> {
    use DesktopOp::*;
    Some(match op {
        // A plugin, hyprexpo.
        Overview => (r#"hl.plugin.hyprexpo.expo("toggle")"#, "hyprexpo:expo toggle"),
        WorkspaceLeft => (r#"hl.dispatch(hl.dsp.focus({ workspace = "e-1" }))"#, "workspace e-1"),
        WorkspaceRight => (r#"hl.dispatch(hl.dsp.focus({ workspace = "e+1" }))"#, "workspace e+1"),
        WindowToPreviousWorkspace => {
            (r#"hl.dispatch(hl.dsp.window.move({ workspace = "e-1" }))"#, "movetoworkspace e-1")
        }
        WindowToNextWorkspace => (r#"hl.dispatch(hl.dsp.window.move({ workspace = "e+1" }))"#, "movetoworkspace e+1"),
        CloseWindow => ("hl.dispatch(hl.dsp.window.close())", "killactive"),
        MaximizeWindow => (r#"hl.dispatch(hl.dsp.window.fullscreen({ mode = "maximized" }))"#, "fullscreen 1"),
        FullscreenWindow => (r#"hl.dispatch(hl.dsp.window.fullscreen({ mode = "fullscreen" }))"#, "fullscreen 0"),
        TileLeft => (r#"hl.dispatch(hl.dsp.window.move({ direction = "left" }))"#, "movewindow l"),
        TileRight => (r#"hl.dispatch(hl.dsp.window.move({ direction = "right" }))"#, "movewindow r"),
        ToggleFloating => ("hl.dispatch(hl.dsp.window.float())", "togglefloating"),
        _ => return None,
    })
}

/// A string in Lua.
fn quote(text: &str) -> String {
    let mut quoted = String::with_capacity(text.len() + 2);
    quoted.push('"');
    for c in text.chars() {
        match c {
            '"' | '\\' => quoted.extend(['\\', c]),
            '\n' => quoted.push_str("\\n"),
            '\r' => quoted.push_str("\\r"),
            '\0' => quoted.push_str("\\0"),
            c => quoted.push(c),
        }
    }
    quoted.push('"');
    quoted
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Answers like Hyprland does, and gives back what it was asked.
    async fn asked(answers: &'static [(&'static str, &'static str)]) -> (Vec<String>, io::Result<()>) {
        let dir = tempfile::tempdir().unwrap();
        let socket = tokio::net::UnixListener::bind(dir.path().join(".socket.sock")).unwrap();
        let server = async {
            let mut asked = Vec::new();
            for (_, answer) in answers {
                let (mut stream, _) = socket.accept().await.unwrap();
                let mut request = vec![0; 1024];
                let n = stream.read(&mut request).await.unwrap();
                asked.push(String::from_utf8_lossy(&request[..n]).into_owned());
                stream.write_all(answer.as_bytes()).await.unwrap();
            }
            asked
        };
        let instance = Instance { dir: dir.path().into() };
        let (asked, result) = tokio::join!(server, instance.exec(r#"notify-send "it's \ here""#));
        for (asked, (expected, _)) in asked.iter().zip(answers) {
            assert_eq!(asked, expected);
        }
        (asked, result)
    }

    #[tokio::test]
    async fn both_languages() {
        const LUA: &str = r#"eval hl.dispatch(hl.dsp.exec_cmd("notify-send \"it's \\ here\""))"#;
        const BEFORE: &str = r#"dispatch exec notify-send "it's \ here""#;
        assert!(asked(&[(LUA, "ok")]).await.1.is_ok());
        assert!(asked(&[(LUA, "unknown request"), (BEFORE, "ok")]).await.1.is_ok());
        assert!(asked(&[(LUA, "error: 1"), (BEFORE, "error: 2")]).await.1.is_err());
    }
}
