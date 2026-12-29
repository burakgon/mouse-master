use std::{fmt, io};

/// What went wrong, in a sentence for people who don't know how updates work.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Trouble(String);

impl Trouble {
    pub fn new(says: impl Into<String>) -> Self {
        Trouble(says.into())
    }
}

impl fmt::Display for Trouble {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Trouble {}

impl From<io::Error> for Trouble {
    fn from(e: io::Error) -> Self {
        Trouble(match e.kind() {
            io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => "There isn’t enough room on the disk.".into(),
            io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem => {
                "Mouse Master isn’t allowed to replace itself where it is.".into()
            }
            io::ErrorKind::NotFound => {
                "Mouse Master isn’t where it was any more. Open it again, and then update.".into()
            }
            _ => format!("The new version can’t be written down: {e}."),
        })
    }
}

#[cfg(feature = "fetch")]
impl From<ureq::Error> for Trouble {
    fn from(e: ureq::Error) -> Self {
        Trouble(match e {
            ureq::Error::StatusCode(403 | 429) => "GitHub is limiting requests right now. Try again later.".into(),
            ureq::Error::StatusCode(code) => format!("GitHub answered with status {code}."),
            _ => "GitHub can’t be reached.".into(),
        })
    }
}
