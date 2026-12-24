//! Single-owner transport. Reading replies, saving and waiting for the engine
//! must never block the WebView event loop or pace Python acquisition.

use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Write},
    process::{Child, ChildStdout, Command, Stdio},
};

pub struct Engine {
    child: Child,
    replies: BufReader<ChildStdout>,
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
        Ok(Self { child, replies })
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

    fn receive(&mut self, id: &str) -> Result<Value, String> {
        let mut response = String::new();
        if self.replies.read_line(&mut response).map_err(|e| e.to_string())? == 0 {
            return Err("Engine disconnected. Check instrument output.".into());
        }
        let reply: Value = serde_json::from_str(&response).map_err(|e| format!("Bad engine response: {e}"))?;
        if reply["id"].as_str() != Some(id) {
            return Err("Unexpected engine response. Check instrument output.".into());
        }
        Ok(reply)
    }

    pub fn request(&mut self, request: &Value) -> Result<Value, String> {
        let id = request["id"].as_str().ok_or("Missing request ID")?;
        if request["op"] == "export_stream" {
            return Err("Use the native CSV writer.".into());
        }
        self.send(request)?;
        let reply = self.receive(id)?;
        if !reply["ok"].is_boolean() {
            return Err("Unexpected engine response. Check instrument output.".into());
        }
        Ok(reply)
    }

    // The calling save operation owns the temporary file. No paths cross
    // the pipe and a failed write must still drain through the terminal reply
    // so the next command (including shutdown) reads its own response.
    pub fn export_csv(&mut self, ids: &[String], file: &mut impl Write) -> Result<(), String> {
        const ID: &str = "native-export";
        self.send(&json!({"id":ID,"op":"export_stream","runIds":ids}))?;
        let mut written = 0_u64;
        let mut failure = None;
        loop {
            let frame = self.receive(ID)?;
            if let Some(ok) = frame["ok"].as_bool() {
                if let Some(error) = failure { return Err(error); }
                if !ok {
                    return Err(frame["error"].as_str().unwrap_or("CSV export failed.").to_owned());
                }
                if written == 0 || frame["data"]["bytes"].as_u64() != Some(written) {
                    return Err("Incomplete CSV export.".into());
                }
                return Ok(());
            }
            if failure.is_some() { continue; }
            let Some(chunk) = frame["chunk"].as_str() else {
                failure = Some("Missing CSV chunk.".to_string());
                continue;
            };
            if chunk.is_empty() || frame["offset"].as_u64() != Some(written) {
                failure = Some("Unexpected CSV offset.".to_string());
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
