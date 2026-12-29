//! Whether the user of this service sits at the computer, and the computer is awake.
//!
//! With fast user switching the session of somebody else can come to the front while this goes on running. What udev
//! allows follows that, but nodes that are open stay open, and the keys that we press would reach the other desktop.
//! So all mice are as they came until our user is back. When the computer goes to sleep, everything is let go too: a
//! button that is down then isn't any more when it wakes up, and nobody would say so.

use std::time::Duration;

use futures::StreamExt;
use tokio::sync::watch;
use tracing::{debug, info};
use zbus::Proxy;
use zbus::zvariant::OwnedObjectPath;

const POLL: Duration = Duration::from_secs(2);
/// Mice need a moment as well to wake up.
const WAKES_UP: Duration = Duration::from_millis(500);

const LOGIND: &str = "org.freedesktop.login1";

async fn proxy<'a>(conn: &zbus::Connection, path: &'a str, interface: &'a str) -> zbus::Result<Proxy<'a>> {
    let builder = zbus::proxy::Builder::<Proxy>::new(conn).destination(LOGIND)?.path(path)?.interface(interface)?;
    // Not every session tells when something changes.
    builder.cache_properties(zbus::proxy::CacheProperties::No).build().await
}

/// Whether the graphical session of the user is in front, or any of theirs if there is no graphical one.
async fn is_in_front(conn: &zbus::Connection, user: &OwnedObjectPath) -> zbus::Result<bool> {
    let user = proxy(conn, user.as_str(), "org.freedesktop.login1.User").await?;
    if let Ok((_, session)) = user.get_property::<(String, OwnedObjectPath)>("Display").await
        && session.as_str() != "/"
    {
        return proxy(conn, session.as_str(), "org.freedesktop.login1.Session").await?.get_property("Active").await;
    }
    Ok(user.get_property::<String>("State").await? == "active")
}

/// Without logind (in a container, say) the user counts as present.
pub async fn run(present: watch::Sender<bool>) {
    if let Err(e) = follow(present).await {
        debug!("logind can't be asked who is there ({e})");
    }
}

async fn follow(present: watch::Sender<bool>) -> zbus::Result<()> {
    let conn = zbus::Connection::system().await?;
    let manager = proxy(&conn, "/org/freedesktop/login1", "org.freedesktop.login1.Manager").await?;
    let user: OwnedObjectPath = manager.call("GetUser", &(unsafe { libc::getuid() },)).await?;
    let mut sleeps = manager.receive_signal("PrepareForSleep").await?;
    let tell = |now: bool| {
        if present.send_if_modified(|before| std::mem::replace(before, now) != now) {
            info!("{}", if now { "the user is here" } else { "the user is away: all mice are as they came" });
        }
    };
    loop {
        if let Ok(now) = is_in_front(&conn, &user).await {
            tell(now);
        }
        let Ok(Some(sleep)) = tokio::time::timeout(POLL, sleeps.next()).await else { continue };
        if sleep.body().deserialize()? {
            tell(false);
            sleeps.next().await;
            tokio::time::sleep(WAKES_UP).await;
        }
    }
}
