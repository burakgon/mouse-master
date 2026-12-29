//! Makes the two halves of a key: `cargo run --example keys -- FOLDER`.
//!
//! The secret half and its password stay in that folder, which nobody else can open. The other half is `key.pub`.

use std::{env, error::Error, fs, io::Read, io::Write, os::unix::fs::OpenOptionsExt, path::PathBuf};

fn main() -> Result<(), Box<dyn Error>> {
    let folder = PathBuf::from(env::args().nth(1).ok_or("Where to?")?);
    let write = |name: &str, text: &str| {
        let file = folder.join(name);
        // One that is there already is never replaced.
        fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(file)?.write_all(text.as_bytes())
    };
    let mut random = [0; 32];
    fs::File::open("/dev/urandom")?.read_exact(&mut random)?;
    let password: String = random.iter().map(|b| format!("{b:02x}")).collect();
    let pair = minisign::KeyPair::generate_encrypted_keypair(Some(password.clone()))?;
    write("update.password", &password)?;
    write("update.key", &pair.sk.to_box(Some("Mouse Master updates"))?.into_string())?;
    write("key.pub", &pair.pk.to_box()?.into_string())?;
    Ok(())
}
