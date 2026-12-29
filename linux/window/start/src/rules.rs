//! The one thing that needs a password: that whoever sits at the computer may hear every mouse, and press keys.
//!
//! It is a file for udev, which gives the devices to the user as they appear. It needs no restart and no new login.

use std::{
    io::{IsTerminal, Write},
    path::Path,
    process::Stdio,
};

use crate::outside;

const RULES: &str = include_str!("../../../data/udev/70-mouse-master.rules");
const PLACE: &str = "/etc/udev/rules.d/70-mouse-master.rules";

/// What 0.1.0 had put there as root when it was built on this computer. That its rules lie there says that it was that one.
const BEFORE: &str = "if cd /usr/local && [ -f share/mouse-master/70-mouse-master.rules ]; then
  rm -f bin/mouse-master bin/mouse-masterd bin/mouse-masterctl lib/systemd/user/mouse-master.service \
    share/dbus-1/services/io.github.burakgon.MouseMaster.Daemon.service share/applications/io.github.burakgon.MouseMaster.desktop \
    share/metainfo/io.github.burakgon.MouseMaster.metainfo.xml share/icons/hicolor/scalable/apps/io.github.burakgon.MouseMaster.svg \
    share/mouse-master/70-mouse-master.rules
  rmdir share/mouse-master
fi";

/// Those that are there already are asked anew, as if they had just been plugged in.
const AGAIN: &str = "udevadm control --reload
udevadm trigger --action=change --subsystem-match=hidraw
udevadm trigger --action=change --subsystem-match=misc --sysname-match=uinput
udevadm trigger --action=change --subsystem-match=input --property-match=ID_INPUT_MOUSE=1
udevadm settle --timeout=5";

/// Asks for the password once. What went wrong is said in a sentence for people.
pub fn allow() -> Result<(), String> {
    let put =
        "set -e\numask 022\nmkdir -p \"${0%/*}\"\ncat > \"$0.new\"\nmv \"$0.new\" \"$0\"\nset +e\nmodprobe uinput";
    as_root(&format!("{put}\n{BEFORE}\n{AGAIN}\nexit 0"), RULES, "sudo ~/.local/bin/mouse-master --allow")
}

/// Whether there is something that `forbid` would take away.
pub fn are_there() -> bool {
    Path::new(PLACE).exists() || Path::new("/usr/local/share/mouse-master/70-mouse-master.rules").exists()
}

pub fn forbid() -> Result<(), String> {
    // By then the program is gone.
    as_root(&format!("rm -f \"$0\" || exit 1\n{BEFORE}\n{AGAIN}\nexit 0"), "", &format!("sudo rm {PLACE}"))
}

/// `by_hand`: what somebody can do where nobody asks for a password.
fn as_root(script: &str, input: &str, by_hand: &str) -> Result<(), String> {
    let shell = |mut command: std::process::Command| {
        command.args(["-c", script, PLACE]);
        command
    };
    let asks = |program: &str| {
        let mut command = outside::command(program);
        command.arg("/bin/sh");
        shell(command)
    };
    let mut command = if rustix::process::geteuid().is_root() {
        shell(outside::command("/bin/sh"))
    } else if has("pkexec") {
        asks("pkexec")
    } else if has("sudo") && std::io::stdin().is_terminal() {
        asks("sudo")
    } else {
        return Err(format!("This system can’t ask for a password. Run “{by_hand}” in a terminal."));
    };
    let failed = |e: std::io::Error| format!("The system can’t be asked: {e}.");
    let mut child =
        command.stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(failed)?;
    // It may be gone already, if the answer was no.
    let _ = child.stdin.take().map(|mut to| to.write_all(input.as_bytes()));
    let said = child.wait_with_output().map_err(failed)?;
    match said.status.code() {
        Some(0) => Ok(()),
        // What pkexec answers if somebody closes its question, or isn't allowed to.
        Some(126 | 127) => Err("The password wasn’t given, so nothing has changed.".into()),
        _ => {
            let said = String::from_utf8_lossy(&said.stderr);
            Err(format!("It didn’t work: {}", said.lines().last().unwrap_or("nobody said why.")))
        }
    }
}

fn has(program: &str) -> bool {
    std::env::var_os("PATH").is_some_and(|path| std::env::split_paths(&path).any(|dir| dir.join(program).is_file()))
}
