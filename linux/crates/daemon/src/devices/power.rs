//! The battery of a mouse that can't be asked itself: the kernel knows some, and BlueZ those of others on the radio.

use std::collections::HashMap;
use std::path::PathBuf;

use zbus::zvariant::{OwnedObjectPath, OwnedValue};

use super::mice::MouseNode;
use super::snapshot::{Charge, Transport};

pub async fn read(nodes: &[MouseNode]) -> Option<Charge> {
    let node = nodes.first()?;
    let place = node.place.clone();
    let known = tokio::task::spawn_blocking(move || of_kernel(place)).await.ok().flatten();
    match known {
        None if node.facts.transport == Transport::Bluetooth => of_bluez(&node.address).await,
        known => known,
    }
}

fn of_kernel(place: PathBuf) -> Option<Charge> {
    let supplies = std::fs::read_dir("/sys/class/power_supply").ok()?.flatten();
    let dir = supplies.filter_map(|s| s.path().canonicalize().ok()).find(|p| p.starts_with(&place))?;
    let read = |name: &str| std::fs::read_to_string(dir.join(name)).ok().map(|s| s.trim().to_string());
    charge(read("capacity"), read("capacity_level"), read("status"))
}

fn charge(capacity: Option<String>, level: Option<String>, status: Option<String>) -> Option<Charge> {
    let roughly = || match level.as_deref()? {
        "Critical" => Some(5),
        "Low" => Some(15),
        "Normal" => Some(55),
        "High" => Some(80),
        "Full" => Some(100),
        _ => None,
    };
    // Zero is what many say while they don't know it yet.
    let percent = capacity.and_then(|c| c.parse().ok()).filter(|p| (1..=100).contains(p)).or_else(roughly)?;
    let is = |what: &str| status.as_deref() == Some(what);
    Some(Charge { percent: Some(percent), charging: is("Charging"), full: is("Full") })
}

async fn of_bluez(address: &str) -> Option<Charge> {
    if address.is_empty() {
        return None;
    }
    let conn = zbus::Connection::system().await.ok()?;
    let (bluez, manager) = (Some("org.bluez"), Some("org.freedesktop.DBus.ObjectManager"));
    let reply = conn.call_method(bluez, "/", manager, "GetManagedObjects", &()).await.ok()?;
    let objects: HashMap<OwnedObjectPath, HashMap<String, HashMap<String, OwnedValue>>> =
        reply.body().deserialize().ok()?;
    let ours = format!("/dev_{}", address.replace(':', "_").to_uppercase());
    let battery =
        objects.iter().filter(|(path, _)| path.ends_with(&ours)).find_map(|(_, i)| i.get("org.bluez.Battery1"));
    let percent = u8::try_from(battery?.get("Percentage")?).ok()?;
    Some(Charge { percent: Some(percent.min(100)), charging: false, full: false })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_the_kernel_writes() {
        let of = |capacity: &str, level: &str, status: &str| {
            let some = |s: &str| (!s.is_empty()).then(|| s.to_string());
            charge(some(capacity), some(level), some(status)).map(|c| (c.percent.unwrap(), c.charging, c.full))
        };
        assert_eq!(of("80", "", "Discharging"), Some((80, false, false)));
        assert_eq!(of("40", "Normal", "Charging"), Some((40, true, false)));
        assert_eq!(of("", "Low", "Unknown"), Some((15, false, false)));
        assert_eq!(of("100", "", "Full"), Some((100, false, true)));
        assert_eq!((of("0", "", "Unknown"), of("", "Unknown", "")), (None, None));
    }
}
