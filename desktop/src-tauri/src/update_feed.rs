//! One stable GitHub Releases feed. The renderer never supplies URLs, bytes,
//! installer paths or keys. Keep network traffic off the measurement pipe.
use base64::prelude::*;
use minisign_verify::{PublicKey, Signature};
use reqwest::{blocking::Client, redirect, StatusCode, Url};
use semver::Version;
use serde_json::{json, Value};
use std::io::Read;
use std::time::Duration;

pub const RELEASES: &str = "https://github.com/Xiaolong-6/HappyMeasure/releases";
const FEED: &str =
    "https://github.com/Xiaolong-6/HappyMeasure/releases/latest/download/latest.json";
const MANIFEST_LIMIT: u64 = 64 * 1024;
const SETUP_LIMIT: u64 = 128 * 1024 * 1024;
const INVALID: &str = "Invalid HappyMeasure update information.";
const UNTRUSTED: &str = "Update signature or version mismatch. Nothing was installed.";
const NETWORK: &str = "Cannot reach GitHub Releases. Check the connection and try again.";

pub struct Release {
    version: Version,
    url: String,
    signature: String,
    notes: String,
}

fn trusted_origin(url: &Url) -> bool {
    url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
        && matches!(
            url.host_str(),
            Some(
                "github.com"
                    | "release-assets.githubusercontent.com"
                    | "objects.githubusercontent.com"
            )
        )
}

fn client() -> Result<Client, String> {
    Client::builder()
        .https_only(true)
        .user_agent(concat!("HappyMeasure/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(8))
        .redirect(redirect::Policy::custom(|hop| {
            if hop.previous().len() < 5 && trusted_origin(hop.url()) {
                hop.follow()
            } else {
                hop.stop()
            }
        }))
        .build()
        .map_err(|_| NETWORK.into())
}

fn limited(input: impl Read, max: u64) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    input
        .take(max + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| NETWORK)?;
    if bytes.is_empty() || bytes.len() as u64 > max {
        return Err("Missing or oversized update data.".into());
    }
    Ok(bytes)
}

fn get(client: &Client, url: &str, max: u64, seconds: u64) -> Result<Option<Vec<u8>>, String> {
    let response = client
        .get(url)
        .timeout(Duration::from_secs(seconds))
        .send()
        .map_err(|_| NETWORK)?;
    if response.status() == StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if response.status() != StatusCode::OK || !trusted_origin(response.url()) {
        return Err(NETWORK.into());
    }
    if response.content_length().is_some_and(|size| size > max) {
        return Err("Update exceeds the download limit.".into());
    }
    limited(response, max).map(Some)
}

// Keep the release tag and Windows asset in the project's display format.
// Reject partially parsed tags, ambiguous channels and build metadata.
fn display_version(version: &Version) -> Result<String, String> {
    if !version.build.is_empty() {
        return Err(INVALID.into());
    }
    let mut label = format!("{}.{}", version.major, version.minor);
    if version.patch != 0 {
        label.push_str(&format!(".{}", version.patch));
    }
    if !version.pre.is_empty() {
        let n = version
            .pre
            .as_str()
            .strip_prefix("beta.")
            .ok_or(INVALID)?
            .parse::<u32>()
            .map_err(|_| INVALID)?;
        label.push_str(&format!("b{n}"));
    }
    Ok(label)
}

fn parse(data: &[u8]) -> Result<Release, String> {
    let doc: Value = serde_json::from_slice(data).map_err(|_| INVALID)?;
    let version = Version::parse(doc["version"].as_str().ok_or(INVALID)?).map_err(|_| INVALID)?;
    let label = display_version(&version)?;
    let url = format!("{RELEASES}/download/v{label}/HappyMeasure-{label}-windows-x64-setup.exe");
    let asset = &doc["platforms"]["windows-x86_64"];
    if asset["url"].as_str() != Some(&url) {
        return Err(INVALID.into());
    }
    let signature = asset["signature"]
        .as_str()
        .ok_or(INVALID)?
        .trim()
        .to_owned();
    if signature.is_empty() || signature.len() > 8192 {
        return Err(INVALID.into());
    }
    let notes = doc["notes"]
        .as_str()
        .unwrap_or("")
        .chars()
        .take(500)
        .collect();
    Ok(Release {
        version,
        url,
        signature,
        notes,
    })
}

fn fetch(http: &Client) -> Result<Option<Release>, String> {
    get(http, FEED, MANIFEST_LIMIT, 15)?
        .as_deref()
        .map(parse)
        .transpose()
}

fn newer(release: &Release) -> bool {
    Version::parse(env!("CARGO_PKG_VERSION")).is_ok_and(|current| release.version > current)
}

fn decode(text: &str) -> Result<String, String> {
    let bytes = BASE64_STANDARD.decode(text.trim()).map_err(|_| UNTRUSTED)?;
    String::from_utf8(bytes).map_err(|_| UNTRUSTED.into())
}

fn key() -> Option<&'static str> {
    option_env!("TAURI_SIGNING_PUBLIC_KEY")
        .map(str::trim)
        .filter(|s| !s.is_empty())
}

pub fn check(installed: bool) -> Result<Value, String> {
    let mut reply = json!({
        "status": "unpublished",
        "installed": installed,
        "installable": installed && key().is_some()
    });
    if let Some(release) = fetch(&client()?)? {
        reply["status"] = json!(if newer(&release) {
            "available"
        } else {
            "current"
        });
        reply["version"] = json!(release.version.to_string());
        reply["notes"] = json!(release.notes);
    }
    Ok(reply)
}

fn confirm(release: &Release, requested: &str) -> Result<(), String> {
    if !newer(release) || requested != release.version.to_string() {
        return Err("The release changed. Check for updates again.".into());
    }
    Ok(())
}

// The updater and the release tool use Tauri CLI's detached signature format.
// Require the version in the signed comment even if the feed is compromised.
fn verify(release: &Release, binary: &[u8], public: &str) -> Result<(), String> {
    let pk = PublicKey::decode(&decode(public)?).map_err(|_| UNTRUSTED)?;
    let sig = Signature::decode(&decode(&release.signature)?).map_err(|_| UNTRUSTED)?;
    pk.verify(binary, &sig, false).map_err(|_| UNTRUSTED)?;
    let mut versions = sig
        .trusted_comment()
        .split('\t')
        .filter_map(|s| s.strip_prefix("version:"));
    if versions.next() != Some(release.version.to_string().as_str()) || versions.next().is_some() {
        return Err(UNTRUSTED.into());
    }
    Ok(())
}

pub fn download(requested: &str) -> Result<Vec<u8>, String> {
    let public = key().ok_or("This build requires a manual update from GitHub Releases.")?;
    let http = client()?;
    let release = fetch(&http)?.ok_or("No published update is available.")?;
    confirm(&release, requested)?;
    let bytes =
        get(&http, &release.url, SETUP_LIMIT, 120)?.ok_or("The installer is unavailable.")?;
    verify(&release, &bytes, public)?;
    Ok(bytes)
}

// Offline release validation only. Never transfer control to a file
// supplied on the command line or change the embedded trust root.
fn verify_local(dir: &std::path::Path, public: &str) -> Result<(), String> {
    let read = |file: &str, max| {
        let handle = std::fs::File::open(dir.join(file)).map_err(|_| INVALID)?;
        limited(handle, max)
    };
    let release = parse(&read("latest.json", MANIFEST_LIMIT)?)?;
    if release.version.to_string() != env!("CARGO_PKG_VERSION") {
        return Err(INVALID.into());
    }
    let file = release.url.rsplit('/').next().ok_or(INVALID)?;
    verify(&release, &read(file, SETUP_LIMIT)?, public)
}

pub fn verify_candidate(dir: &std::path::Path) -> bool {
    key().is_some_and(|public| verify_local(dir, public).is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;
    // Disposable Tauri CLI 2.13.1 test signer, "test\\n" with --app-version 1.2.0-beta.25.
    // These are public verification data only.
    const PUBLIC:&str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEU4RERCQjFBM0E1ODUxRTIKUldUaVVWZzZHcnZkNkxGQ2xiQ1lxZUZPNThqMHQ0alR5Q3k3WUZKQjZmWjZmYWRxUkwySEVSaHMK";
    const SIGNATURE:&str="dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVUaVVWZzZHcnZkNkVsMSs0RUJyOWJhNEtGemFJOGMxVXkyMkt5eHdiZ1VQNHpuSFVjdU1NTVdHQU5valYreDN0WHJXYXpFWWUyVFFxRFVwTS9oNG5Hc0FWQSs4eVpuY2dzPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4MTEwOTk1CWZpbGU6YnVuZGxlLmV4ZQl2ZXJzaW9uOjEuMi4wLWJldGEuMjUKSzNWMUdicllvTmExd0hFMlFoVVJ1UDBqL3AvUE1JL0VuQ1dBc0JOVnlybEM4QktyZGhXWGFaM1QwTnh6VzgvMmhET3cvSXZlL0NhNlpibnoyMTlvQkE9PQo=";

    #[test]
    fn verify_generated_installer_when_provided() {
        if let Some(dir) = std::env::var_os("HM_TEST_FEED") {
            let public = std::env::var("HM_TEST_PUBLIC").unwrap();
            verify_local(std::path::Path::new(&dir), &public).unwrap();
        }
    }

    fn metadata() -> Value {
        json!({"version":"1.2.0-beta.25", "platforms":{"windows-x86_64":{
            "url":format!("{RELEASES}/download/v1.2b25/HappyMeasure-1.2b25-windows-x64-setup.exe"),
            "signature":SIGNATURE
        }}})
    }

    #[test]
    fn verify_tauri_fixture_reject_corruption_and_version_substitution() {
        let mut release = parse(metadata().to_string().as_bytes()).unwrap();
        verify(&release, b"test\n", PUBLIC).unwrap();
        assert!(verify(&release, b"edited", PUBLIC).is_err());
        assert!(verify(&release, b"test\n", "").is_err());
        release.version = Version::parse("1.2.0-beta.26").unwrap();
        assert!(verify(&release, b"test\n", PUBLIC).is_err());
    }

    #[test]
    fn downloads_only_the_confirmed_newer_release() {
        let mut release = parse(metadata().to_string().as_bytes()).unwrap();
        let mut next = Version::parse(env!("CARGO_PKG_VERSION")).unwrap();
        next.major += 1;
        release.version = next.clone();
        assert!(confirm(&release, &next.to_string()).is_ok());
        assert!(confirm(&release, "unexpected").is_err());
        release.version = Version::parse(env!("CARGO_PKG_VERSION")).unwrap();
        assert!(confirm(&release, env!("CARGO_PKG_VERSION")).is_err());
        release.version = Version::new(0, 0, 1);
        assert!(confirm(&release, "0.0.1").is_err());
    }

    #[test]
    fn malformed_feeds_and_external_assets_are_rejected() {
        let mut doc = metadata();
        for bad in [
            "https://example.com/HappyMeasure.exe",
            "file:///tmp/setup.exe",
            "../setup.exe",
        ] {
            doc["platforms"]["windows-x86_64"]["url"] = json!(bad);
            assert!(parse(doc.to_string().as_bytes()).is_err());
        }
        let mut doc = metadata();
        doc["platforms"]["windows-x86_64"]["signature"] = Value::Null;
        assert!(parse(doc.to_string().as_bytes()).is_err());
        assert!(parse(b"not JSON").is_err());
        assert!(parse(b"{}").is_err());
        assert!(limited(b"more".as_slice(), 3).is_err());
        assert!(limited(b"".as_slice(), 3).is_err());
        for url in [
            "http://github.com/x",
            "https://github.com.example.com/x",
            "https://example.com@github.com",
            "https://github.com:9090",
        ] {
            assert!(!trusted_origin(&Url::parse(url).unwrap()));
        }
        assert!(trusted_origin(
            &Url::parse("https://release-assets.githubusercontent.com/asset").unwrap()
        ));
    }
}
