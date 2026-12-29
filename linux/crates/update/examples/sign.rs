//! Signs a file of a release: `cargo run --example sign -- FILE VERSION` writes `FILE.sig`.
//!
//! The key and its password come from `MOUSE_MASTER_KEY` and `MOUSE_MASTER_KEY_PASSWORD`.

use std::{env, error::Error, fs, io::Cursor};

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = env::args().skip(1);
    let (file, version) = (args.next().ok_or("Which file?")?, args.next().ok_or("Which version?")?);
    let key = minisign::SecretKeyBox::from_string(&env::var("MOUSE_MASTER_KEY")?)?;
    let key = key.into_secret_key(Some(env::var("MOUSE_MASTER_KEY_PASSWORD")?.trim().to_string()))?;
    let public = minisign::PublicKey::from_secret_key(&key)?;
    // It says for which version it is, which is checked along with the file.
    let comment = format!("Mouse Master {version}");
    let signed = minisign::sign(Some(&public), &key, Cursor::new(fs::read(&file)?), Some(&comment), None)?;
    fs::write(format!("{file}.sig"), signed.into_string())?;
    // Only a signature that the app will take is worth something.
    let ours = minisign::PublicKeyBox::from_string(include_str!("../key.pub"))?.into_public_key()?;
    if ours != public {
        return Err("This isn't the key that Mouse Master knows.".into());
    }
    Ok(())
}
