//! The newest release, and how it gets here.

use std::{env, io::Read, time::Duration};

use minisign_verify::{PublicKey, Signature};
use serde::Deserialize;
use ureq::ResponseExt;

use crate::{FILE, Trouble, VERSION};

const NEWEST: &str = "https://api.github.com/repos/burakgon/mouse-master/releases/latest";
/// Leads to the page of the newest release. All who share one address, a whole office or street, may ask the one above 60
/// times an hour together. Then this one still answers.
const PAGE: &str = "https://github.com/burakgon/mouse-master/releases/latest";
/// Names something else that answers like GitHub does, for tests. What it offers still has to be signed by us.
const FEED: &str = "MOUSE_MASTER_FEED";
/// Whoever has the other half of it makes the releases.
const KEY: &str = include_str!("../key.pub");
/// Much more than Mouse Master will ever be.
const MOST: u64 = 512 << 20;

/// A version that is out.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Release {
    pub version: String,
    /// What is new in it, in Markdown.
    pub notes: Option<String>,
    /// Its page on GitHub.
    pub page: String,
    file: Option<Asset>,
    signature: Option<Asset>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
struct Asset {
    name: String,
    #[serde(rename = "browser_download_url")]
    url: String,
    #[serde(default)]
    size: u64,
}

impl Release {
    pub fn is_newer_than(&self, version: &str) -> bool {
        parts(&self.version) > parts(version)
    }

    /// It has a file for this computer, and a signature.
    pub fn can_be_fetched(&self) -> bool {
        self.file.is_some() && self.signature.is_some()
    }

    /// What there is to know from the address of its page alone. What a release brings is always called the same.
    fn at(page: &str) -> Option<Release> {
        let (site, tag) = page.split_once("/tag/")?;
        let named = |name: &str| Asset { name: name.into(), url: format!("{site}/download/{tag}/{name}"), size: 0 };
        Some(Release {
            version: tag.trim_start_matches('v').to_string(),
            notes: None,
            page: page.to_string(),
            file: Some(named(FILE)),
            signature: Some(named(&format!("{FILE}.sig"))),
        })
    }

    /// Nothing for a draft, or for what isn't meant for everybody yet.
    fn read(text: &str) -> Result<Option<Release>, Trouble> {
        #[derive(Deserialize)]
        struct Told {
            tag_name: String,
            body: Option<String>,
            html_url: String,
            #[serde(default)]
            draft: bool,
            #[serde(default)]
            prerelease: bool,
            #[serde(default)]
            assets: Vec<Asset>,
        }
        let told: Told = serde_json::from_str(text).map_err(|_| Trouble::new("GitHub isn’t answering properly."))?;
        if told.draft || told.prerelease {
            return Ok(None);
        }
        let named = |name: &str| told.assets.iter().find(|a| a.name == name).cloned();
        Ok(Some(Release {
            version: told.tag_name.trim_start_matches('v').to_string(),
            notes: told.body.filter(|n| !n.trim().is_empty()),
            page: told.html_url,
            file: named(FILE),
            signature: named(&format!("{FILE}.sig")),
        }))
    }
}

/// "v2.1", "2.1.0-beta" → (2, 1, 0)
fn parts(version: &str) -> (u64, u64, u64) {
    let core = version.trim().trim_start_matches('v').split(['-', '+', ' ']).next().unwrap_or_default();
    let mut numbers = core.split('.').map(|p| p.parse().unwrap_or(0));
    let mut next = || numbers.next().unwrap_or(0);
    (next(), next(), next())
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .user_agent(format!("MouseMaster/{VERSION}"))
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_recv_response(Some(Duration::from_secs(30)))
        // Long enough for a slow net. A computer that was asleep meanwhile would wait for the rest for ever.
        .timeout_recv_body(Some(Duration::from_secs(30 * 60)))
        .build()
        .into()
}

/// The newest release, or nothing if there is none yet. Takes as long as GitHub does.
pub fn newest() -> Result<Option<Release>, Trouble> {
    match env::var(FEED) {
        Ok(feed) => ask(&feed, None),
        Err(_) => ask(NEWEST, Some(PAGE)),
    }
}

fn ask(feed: &str, page: Option<&str>) -> Result<Option<Release>, Trouble> {
    let answer = agent()
        .get(feed)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .call();
    match (answer, page) {
        (Err(ureq::Error::StatusCode(404)), _) => Ok(None),
        (Err(ureq::Error::StatusCode(403 | 429)), Some(page)) => {
            Ok(Release::at(&agent().head(page).call()?.get_uri().to_string()))
        }
        (Err(e), _) => Err(e.into()),
        (Ok(mut answer), _) => Release::read(&answer.body_mut().read_to_string()?),
    }
}

/// Fetches it and checks it. `share`: how much of it is here, from 0 to 1.
pub fn fetch(release: &Release, share: impl FnMut(f32)) -> Result<Vec<u8>, Trouble> {
    fetch_signed(release, KEY, share)
}

fn fetch_signed(release: &Release, key: &str, share: impl FnMut(f32)) -> Result<Vec<u8>, Trouble> {
    let (Some(file), Some(signature)) = (&release.file, &release.signature) else {
        return Err(Trouble::new(format!("{} has no file for this computer yet.", release.version)));
    };
    // The small one first: without it the other is of no use.
    let signature = agent().get(&signature.url).call()?.body_mut().read_to_string()?;
    let mut answer = agent().get(&file.url).call()?;
    let size = if file.size > 0 { file.size } else { answer.body().content_length().unwrap_or(0) };
    let bytes = read(answer.body_mut().as_reader(), size, share)?;
    check(&bytes, &signature, key, &release.version)?;
    Ok(bytes)
}

fn read(mut from: impl Read, size: u64, mut share: impl FnMut(f32)) -> Result<Vec<u8>, Trouble> {
    let cut = || Trouble::new("The download broke off. Try again.");
    let mut bytes = Vec::with_capacity(size.min(MOST) as usize);
    let mut piece = vec![0; 64 << 10];
    loop {
        let n = from.read(&mut piece).map_err(|_| cut())?;
        if n == 0 {
            break;
        }
        bytes.extend_from_slice(&piece[..n]);
        if bytes.len() as u64 > MOST {
            return Err(Trouble::new("What arrived isn’t Mouse Master, and has been thrown away."));
        }
        share((bytes.len() as f32 / size.max(1) as f32).min(1.0));
    }
    if size > 0 && bytes.len() as u64 != size { Err(cut()) } else { Ok(bytes) }
}

/// The very bytes that were signed, by us, as this version. An older file can't be passed off as a newer one: the
/// signature says which version it is for.
fn check(bytes: &[u8], signature: &str, key: &str, version: &str) -> Result<(), Trouble> {
    let damaged = |_| Trouble::new("What arrived was damaged, and has been thrown away.");
    let key = PublicKey::decode(key).map_err(damaged)?;
    let signature = Signature::decode(signature).map_err(damaged)?;
    key.verify(bytes, &signature, false).map_err(damaged)?;
    if signature.trusted_comment() != format!("Mouse Master {version}") {
        return Err(Trouble::new("What arrived is another version, and has been thrown away."));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::{
        collections::HashMap,
        io::{BufRead, BufReader, Cursor, Write},
        net::TcpListener,
    };

    use super::*;

    /// Two halves of a key that only this test knows.
    struct Pair(minisign::KeyPair);

    impl Pair {
        fn new() -> Self {
            Pair(minisign::KeyPair::generate_unencrypted_keypair().unwrap())
        }
        fn public(&self) -> String {
            self.0.pk.to_box().unwrap().into_string()
        }
        fn signs(&self, bytes: &[u8], version: &str) -> String {
            let comment = format!("Mouse Master {version}");
            let signed = minisign::sign(Some(&self.0.pk), &self.0.sk, Cursor::new(bytes), Some(&comment), None);
            signed.unwrap().into_string()
        }
    }

    /// Answers like GitHub, from this computer. `cut`: it breaks off half way.
    fn serves(files: HashMap<&'static str, Vec<u8>>, cut: bool) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut asked = String::new();
                let mut lines = BufReader::new(stream.try_clone().unwrap());
                lines.read_line(&mut asked).unwrap();
                while lines.read_line(&mut String::new()).unwrap() > 2 {}
                let name = asked.split(' ').nth(1).unwrap().trim_start_matches('/');
                let Some(bytes) = files.get(name) else {
                    let says = match name {
                        "limited" => "403 Forbidden",
                        "latest" => "302 Found\r\nLocation: /releases/tag/v2.1.0",
                        _ => "404 Not Found",
                    };
                    write!(stream, "HTTP/1.1 {says}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
                    continue;
                };
                write!(stream, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", bytes.len())
                    .unwrap();
                let part = if cut && name.ends_with(FILE) { &bytes[..bytes.len() / 2] } else { &bytes[..] };
                stream.write_all(part).unwrap();
            }
        });
        address
    }

    fn release(address: &str, version: &str, size: usize) -> Release {
        let told = serde_json::json!({
            "tag_name": format!("v{version}"), "body": "### New\n- It is quicker.", "html_url": "https://github.com/x",
            "assets": [
                { "name": "Mouse-Master.zip", "browser_download_url": format!("{address}/mac"), "size": 1 },
                { "name": FILE, "browser_download_url": format!("{address}/{FILE}"), "size": size },
                { "name": format!("{FILE}.sig"), "browser_download_url": format!("{address}/{FILE}.sig"), "size": 1 },
            ],
        });
        Release::read(&told.to_string()).unwrap().unwrap()
    }

    const SIGNATURE: &str = "Mouse-Master-x86_64.AppImage.sig";

    #[test]
    fn a_release_that_we_have_signed_arrives() {
        let (pair, file) = (Pair::new(), vec![7u8; 300_000]);
        let address =
            serves(HashMap::from([(FILE, file.clone()), (SIGNATURE, pair.signs(&file, "2.1.0").into())]), false);
        let release = release(&address, "2.1.0", file.len());
        assert!(release.can_be_fetched() && release.is_newer_than("2.0.9") && !release.is_newer_than("2.1.0"));
        assert_eq!(release.notes.as_deref(), Some("### New\n- It is quicker."));
        let mut last = 0.0;
        let bytes = fetch_signed(&release, &pair.public(), |share| {
            assert!(share >= last);
            last = share;
        });
        assert_eq!(bytes.unwrap(), file);
        assert_eq!(last, 1.0);
    }

    #[test]
    fn if_too_many_have_asked_its_page_leads_there() {
        let (pair, file) = (Pair::new(), vec![7u8; 1000]);
        let address = serves(
            HashMap::from([
                ("releases/tag/v2.1.0", vec![]),
                ("releases/download/v2.1.0/Mouse-Master-x86_64.AppImage", file.clone()),
                ("releases/download/v2.1.0/Mouse-Master-x86_64.AppImage.sig", pair.signs(&file, "2.1.0").into()),
            ]),
            false,
        );
        let (feed, page) = (format!("{address}/limited"), format!("{address}/latest"));
        let found = ask(&feed, Some(&page)).unwrap().unwrap();
        assert!(found.version == "2.1.0" && found.page.ends_with("/releases/tag/v2.1.0") && found.can_be_fetched());
        let mut last = 0.0;
        assert_eq!(fetch_signed(&found, &pair.public(), |share| last = share).unwrap(), file);
        assert_eq!(last, 1.0);
        // There is no other way to somebody else's feed, and without a release there is no page of one.
        assert_eq!(
            ask(&feed, None).unwrap_err().to_string(),
            "GitHub is limiting requests right now. Try again later."
        );
        assert_eq!(Release::at("https://github.com/burakgon/mouse-master/releases"), None);
    }

    #[test]
    fn what_somebody_else_has_signed_does_not() {
        let (ours, theirs, file) = (Pair::new(), Pair::new(), vec![7u8; 1000]);
        let address =
            serves(HashMap::from([(FILE, file.clone()), (SIGNATURE, theirs.signs(&file, "2.1.0").into())]), false);
        let trouble = fetch_signed(&release(&address, "2.1.0", 1000), &ours.public(), |_| {}).unwrap_err();
        assert_eq!(trouble.to_string(), "What arrived was damaged, and has been thrown away.");
        // Nor with the key that is really built in.
        assert!(fetch(&release(&address, "2.1.0", 1000), |_| {}).is_err());
    }

    #[test]
    fn a_file_that_was_changed_does_not() {
        let (pair, file) = (Pair::new(), vec![7u8; 1000]);
        let signature = pair.signs(&file, "2.1.0");
        let mut other = file.clone();
        other[500] = 8;
        assert!(check(&file, &signature, &pair.public(), "2.1.0").is_ok());
        assert!(check(&other, &signature, &pair.public(), "2.1.0").is_err());
        assert!(check(&file, "nothing like a signature", &pair.public(), "2.1.0").is_err());
        assert!(check(&file, "", &pair.public(), "2.1.0").is_err());
    }

    #[test]
    fn an_older_file_does_not_pass_as_a_newer_one() {
        let (pair, file) = (Pair::new(), vec![7u8; 1000]);
        let signature = pair.signs(&file, "2.0.0");
        let trouble = check(&file, &signature, &pair.public(), "9.0.0").unwrap_err();
        assert_eq!(trouble.to_string(), "What arrived is another version, and has been thrown away.");
        // What the signature says about itself can't be written anew either.
        assert!(check(&file, &signature.replace("2.0.0", "9.0.0"), &pair.public(), "9.0.0").is_err());
    }

    #[test]
    fn a_download_that_breaks_off_is_not_taken() {
        let (pair, file) = (Pair::new(), vec![7u8; 300_000]);
        let address =
            serves(HashMap::from([(FILE, file.clone()), (SIGNATURE, pair.signs(&file, "2.1.0").into())]), true);
        let trouble = fetch_signed(&release(&address, "2.1.0", file.len()), &pair.public(), |_| {}).unwrap_err();
        assert_eq!(trouble.to_string(), "The download broke off. Try again.");
        // Neither is one that is smaller than GitHub says, though it ends as it should.
        assert!(read(Cursor::new(vec![0; 10]), 11, |_| {}).is_err());
    }

    #[test]
    fn what_is_not_there_is_said_plainly() {
        let address = serves(HashMap::new(), false);
        let trouble = fetch_signed(&release(&address, "2.1.0", 5), &Pair::new().public(), |_| {}).unwrap_err();
        assert_eq!(trouble.to_string(), "GitHub answered with status 404.");
        let told = r#"{"tag_name":"v2.1.0","html_url":"x","assets":[]}"#;
        let empty = Release::read(told).unwrap().unwrap();
        assert!(!empty.can_be_fetched());
        assert_eq!(fetch(&empty, |_| {}).unwrap_err().to_string(), "2.1.0 has no file for this computer yet.");
        assert!(Release::read("<html>").is_err());
        assert_eq!(Release::read(r#"{"tag_name":"v3","html_url":"x","draft":true}"#), Ok(None));
        assert_eq!(Release::read(r#"{"tag_name":"v3","html_url":"x","prerelease":true}"#), Ok(None));
    }

    #[test]
    fn compares_versions() {
        let newer = |a: &str, b: &str| parts(a) > parts(b);
        assert!(
            newer("2.0.1", "2.0.0") && newer("2.10", "2.9.9") && newer("v3", "2.9") && newer("2.0.1-beta", "2.0.0")
        );
        assert!(!newer("2.0", "2.0.0") && !newer("1.9.9", "2.0.0") && !newer("garbage", "0.1.0"));
    }

    #[test]
    fn the_key_that_is_built_in_is_one() {
        assert!(PublicKey::decode(KEY).is_ok());
    }
}
