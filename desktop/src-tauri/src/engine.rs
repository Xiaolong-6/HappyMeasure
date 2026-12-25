//! Single-owner transport. Reading replies, saving and waiting for the engine
//! must never block the WebView event loop or pace Python acquisition.

use serde_json::{json, Value};
use std::{
    collections::HashSet,
    io::{BufRead, BufReader, Write},
    process::{Child, Command, Stdio},
    sync::mpsc::{sync_channel, Receiver, RecvTimeoutError},
    time::{Duration, Instant},
};

pub struct Engine {
    child: Child,
    replies: Receiver<Result<Value, String>>,
    expired: HashSet<String>,
}

impl Engine {
    pub fn spawn(probe: Option<&tempfile::TempDir>) -> Result<Self, String> {
        let path = std::env::current_exe()
            .map_err(|e| e.to_string())?
            .with_file_name("HappyMeasure.Engine.exe");
        let mut command = Command::new(path);
        if let Some(dir) = probe {
            command.env("HAPPYMEASURE_DATA_DIR", dir.path());
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .env("PYTHONIOENCODING", "utf-8")
            .spawn()
            .map_err(|e| format!("Cannot start HappyMeasure.Engine.exe. Extract the complete portable folder.\n{e}"))?;
        let replies = BufReader::new(child.stdout.take().ok_or("Missing engine output")?);
        // A missing control reply must release the command mutex so that
        // Stop can still be sent. Bound read-ahead during large CSV exports.
        let (tx, rx) = sync_channel(1);
        std::thread::Builder::new().name("engine-replies".into()).spawn(move || {
            for line in replies.lines() {
                let frame = line.map_err(|e| e.to_string()).and_then(|text|
                    serde_json::from_str::<Value>(&text).map_err(|e| format!("Bad engine response: {e}"))
                );
                let failed = frame.is_err();
                if tx.send(frame).is_err() || failed {
                    break;
                }
            }
        }).map_err(|e| e.to_string())?;
        Ok(Self { child, replies: rx, expired: HashSet::new() })
    }

    fn send(&mut self, request: &Value) -> Result<(), String> {
        let mut frame = serde_json::to_vec(request).map_err(|e| e.to_string())?;
        frame.push(b'\n');
        self.child
            .stdin
            .as_mut()
            .ok_or("Missing engine input")?
            .write_all(&frame)
            .map_err(|e| format!("Engine unavailable. Check instrument output. {e}"))
    }

    fn receive(&mut self, id: &str, deadline: Option<Instant>) -> Result<Value, String> {
        loop {
            let frame = match deadline {
                Some(limit) => self.replies.recv_timeout(limit.saturating_duration_since(Instant::now())),
                None => self.replies.recv().map_err(|_| RecvTimeoutError::Disconnected),
            };
            let reply = match frame {
                Ok(value) => value?,
                Err(RecvTimeoutError::Timeout) => {
                    self.expired.insert(id.to_owned());
                    return Err("Engine acknowledgement timed out. Check instrument output.".into());
                }
                Err(RecvTimeoutError::Disconnected) => {
                    return Err("Engine disconnected. Check instrument output.".into());
                }
            };
            match reply["id"].as_str() {
                Some(actual) if actual == id => return Ok(reply),
                // Only a previously abandoned, single-response command can be skipped.
                Some(actual) if self.expired.remove(actual) => continue,
                _ => return Err("Unexpected engine response. Check instrument output.".into()),
            }
        }
    }

    pub fn request(&mut self, request: &Value) -> Result<Value, String> {
        let id = request["id"].as_str().ok_or("Missing request ID")?;
        if request["op"] == "export_stream" {
            return Err("Use the native CSV writer.".into());
        }
        if self.expired.contains(id) {
            return Err("Expired request ID.".into());
        }
        let deadline = match request["op"].as_str() {
            Some("start") => Some(Instant::now() + Duration::from_secs(7)),
            Some("stop" | "abort_start" | "poll" | "pause" | "resume" | "range") =>
                Some(Instant::now() + Duration::from_millis(2500)),
            _ => None,
        };
        self.send(request)?;
        let reply = self.receive(id, deadline)?;
        if !reply["ok"].is_boolean() {
            return Err("Unexpected engine response. Check instrument output.".into());
        }
        Ok(reply)
    }

    // The calling save operation owns the temporary file. No paths cross
    // the pipe and a failed write must still drain through the terminal reply
    // so the next command (including shutdown) reads its own response.
    pub fn export_records(&mut self, ids: &[String], workspace: Option<Value>, file: &mut impl Write) -> Result<(), String> {
        const ID: &str = "native-export";
        self.send(&json!({"id":ID,"op":"export_stream","runIds":ids,"workspace":workspace}))?;
        let mut written = 0_u64;
        let mut failure = None;
        loop {
            let frame = self.receive(ID, None)?;
            if let Some(ok) = frame["ok"].as_bool() {
                if let Some(error) = failure { return Err(error); }
                if !ok {
                    return Err(frame["error"].as_str().unwrap_or("Export failed.").to_owned());
                }
                if written == 0 || frame["data"]["bytes"].as_u64() != Some(written) {
                    return Err("Incomplete export.".into());
                }
                return Ok(());
            }
            if failure.is_some() { continue; }
            let Some(chunk) = frame["chunk"].as_str() else {
                failure = Some("Missing export chunk.".to_string());
                continue;
            };
            if chunk.is_empty() || frame["offset"].as_u64() != Some(written) {
                failure = Some("Unexpected export offset.".to_string());
            } else if let Err(e) = file.write_all(chunk.as_bytes()) {
                failure = Some(e.to_string());
            } else {
                written += chunk.len() as u64;
            }
        }
    }

    pub fn request_shutdown(&mut self) -> Result<Value, String> {
        self.request(&json!({"id":"native-close","op":"shutdown"}))
    }

    pub fn wait(mut self) -> Result<(), String> {
        drop(self.replies);
        drop(self.child.stdin.take());
        let status = self.child.wait().map_err(|e| e.to_string())?;
        if !status.success() {
            return Err(format!("Engine exited with {status}"));
        }
        Ok(())
    }
}

/// Package gate. Exercise the exact executable pairing and encoding used in
/// production without opening a device, changing output or writing a trace.
pub fn self_test() -> Result<(), String> {
    let mut engine = Engine::spawn(None)?;
    let result = engine.request(&json!({"id":"native-Ω","op":"hello"}));
    let closing = engine.request_shutdown();
    engine.wait()?;
    if closing?["ok"] != true {
        return Err("Engine rejected shutdown".into());
    }
    let reply = result?;
    if reply["ok"] != true || !reply["data"]["version"].is_string()
        || reply["data"]["models"].as_array().is_none_or(Vec::is_empty) {
        return Err("Engine handshake failed".into());
    }
    Ok(())
}
