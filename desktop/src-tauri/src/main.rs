#![cfg_attr(windows, windows_subsystem = "windows")]

mod engine;

use engine::Engine;
use serde_json::Value;
use std::{
    io::Write,
    path::Path,
    process::ExitCode,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};
use tauri::{async_runtime::spawn_blocking, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

// This window renders snapshots from the main view. It must not create
// a second Python process or connect to a second instrument.
#[tauri::command]
async fn open_panel(app: tauri::AppHandle, channel: String) -> Result<(), String> {
    if channel.len() > 64 || !channel.starts_with("panel-") ||
        !channel.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
        return Err("Invalid panel identifier.".into());
    }
    if let Some(panel) = app.get_webview_window("panel") {
        panel.unminimize().map_err(|e| e.to_string())?;
        return panel.set_focus().map_err(|e| e.to_string());
    }
    let probe = app.state::<Arc<Session>>().probe.is_some();
    let init = format!("window.__hmPanel = '{channel}'; window.__hmProbe = {probe};");
    WebviewWindowBuilder::new(&app, "panel", WebviewUrl::App("index.html".into()))
        .initialization_script(init.as_str())
        .title("HappyMeasure · Front panel")
        .inner_size(640.0, 434.0)
        .min_inner_size(420.0, 336.0)
        .build().map(|_| ()).map_err(|e| e.to_string())
}

struct Session {
    child: Mutex<Option<Engine>>,
    closing: AtomicBool,
    probe: Option<tempfile::TempDir>,
    mounted: Arc<AtomicBool>,
    rejected: AtomicBool,
}

// The packaged probe starts a simulator in an isolated data directory. Its
// first close must fail, the WebView must retry, then the second close may exit.
#[tauri::command]
fn desktop_ready(session: tauri::State<'_, Arc<Session>>) -> bool {
    session.probe.is_some()
}

#[tauri::command]
async fn probe_close(
    window: tauri::Window,
    session: tauri::State<'_, Arc<Session>>,
) -> Result<(), String> {
    let Some(dir) = &session.probe else { return Ok(()); };
    if window.label() == "main" {
        if !session.rejected.load(Ordering::Acquire) {
            return Err("Missing backup failure".into());
        }
        let written = std::fs::read_dir(dir.path().join("backups"))
            .map_err(|e| e.to_string())?
            .flatten()
            .any(|f| f.path().extension().is_some_and(|ext| ext == "csv")
                && f.metadata().is_ok_and(|m| m.len() > 0));
        if !written { return Err("Missing recovery CSV".into()); }
        let export = std::fs::read_to_string(dir.path().join("export.csv"))
            .map_err(|e| e.to_string())?;
        if !export.lines().nth(4).is_some_and(|s| s.starts_with("Elapsed_s,"))
            || export.lines().nth(5).is_none() {
            return Err("Native CSV export is incomplete.".into());
        }
        session.mounted.store(true, Ordering::Release);
    } else if window.label() != "panel" || session.rejected.load(Ordering::Acquire) {
        return Ok(());
    }
    window.get_webview_window("main").ok_or("Missing main window")?
        .close().map_err(|e| e.to_string())
}

#[tauri::command]
async fn engine(window: tauri::Window, state: tauri::State<'_, Arc<Session>>, request: Value) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("Use the main window for engine access.".into());
    }
    let session = Arc::clone(state.inner());
    spawn_blocking(move || {
        let mut slot = session.child.lock().map_err(|_| "Engine transport failed")?;
        if session.probe.is_some()
            && (request["op"] == "diagnostic" ||
                ((request["op"] == "start" || request["op"] == "connect") &&
                    request["config"]["debug"] != true)) {
            return Err("The packaged probe only accepts the simulator.".into());
        }
        if request["op"] == "shutdown" ||
            (session.closing.load(Ordering::Acquire) && request["op"] != "poll" && request["op"] != "stop") {
            return Err("The native window manages shutdown.".into());
        }
        slot.as_mut().ok_or("Engine is closed")?.request(&request)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_file(
    window: tauri::Window,
    state: tauri::State<'_, Arc<Session>>,
    name: String,
    bytes: Vec<u8>,
    run_ids: Option<Vec<String>>,
) -> Result<Option<String>, String> {
    if window.label() != "main" {
        return Err("Use the main window for exports.".into());
    }
    let session = Arc::clone(state.inner());
    spawn_blocking(move || -> Result<Option<String>, String> {
        let suggested = Path::new(&name);
        let extension = suggested.extension().and_then(|s| s.to_str()).ok_or("Missing file format")?;
        if !matches!(extension, "csv" | "png" | "txt" | "json") || name.contains(['/', '\\', ':', '\0']) {
            return Err("Invalid export name or format".into());
        }
        let path = if let Some(dir) = &session.probe {
            // The simulator-only package gate exercises the normal CSV writer
            // against an isolated destination, without interacting with a user.
            if run_ids.is_none() || name != "HappyMeasure-probe.csv" {
                return Err("Unexpected test export.".into());
            }
            dir.path().join("export.csv")
        } else {
            let Some(chosen) = rfd::FileDialog::new()
                .set_parent(&window)
                .add_filter(extension.to_uppercase(), &[extension])
                .set_file_name(&name)
                .save_file()
            else {
                return Ok(None);
            };
            chosen
        };
        if !path.extension().and_then(|s| s.to_str()).is_some_and(|s| s.eq_ignore_ascii_case(extension)) {
            return Err(format!("Choose a .{extension} file."));
        }
        // Keep the original file if writing the replacement fails.
        let mut temporary = tempfile::NamedTempFile::new_in(path.parent().ok_or("Missing export folder")?)
            .map_err(|e| e.to_string())?;
        if let Some(ids) = run_ids {
            if extension != "csv" || !bytes.is_empty() {
                return Err("Invalid measurement export.".into());
            }
            // Only choose and open the destination in native code. Fetch the
            // CSV after the dialog without holding the pipe while it is open.
            let reply = {
                let mut slot = session.child.lock().map_err(|_| "Engine transport failed")?;
                if session.closing.load(Ordering::Acquire) {
                    return Err("The main window is closing.".into());
                }
                slot.as_mut().ok_or("Engine is closed")?.request(&serde_json::json!({
                    "id": "native-export", "op": "export", "runIds": ids
                }))?
            };
            if reply["ok"] != true {
                return Err(reply["error"].as_str().unwrap_or("CSV export failed.").to_owned());
            }
            let csv = reply["data"]["csv"].as_str().ok_or("Missing CSV data.")?;
            temporary.write_all(csv.as_bytes()).map_err(|e| e.to_string())?;
        } else {
            temporary.write_all(&bytes).map_err(|e| e.to_string())?;
        }
        temporary.as_file().sync_all().map_err(|e| e.to_string())?;
        temporary.persist(&path).map_err(|e| e.to_string())?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn alert(text: &str) {
    rfd::MessageDialog::new()
        .set_level(rfd::MessageLevel::Error)
        .set_title("HappyMeasure")
        .set_description(text)
        .show();
}

fn run(probe: bool) -> Result<(), String> {
    let mounted = Arc::new(AtomicBool::new(false));
    let data = if probe {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        std::fs::write(dir.path().join("backups"), b"blocked").map_err(|e| e.to_string())?;
        Some(dir)
    } else { None };
    let session = Arc::new(Session {
        child: Mutex::new(Some(Engine::spawn(data.as_ref())?)),
        closing: AtomicBool::new(false),
        probe: data,
        rejected: AtomicBool::new(false),
        mounted: Arc::clone(&mounted),
    });
    tauri::Builder::default()
        .manage(session)
        .invoke_handler(tauri::generate_handler![engine, save_file, desktop_ready, open_panel, probe_close])
        .on_window_event(|window, event| {
            if window.label() != "main" { return; }
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let session = Arc::clone(window.state::<Arc<Session>>().inner());
                if session.closing.swap(true, Ordering::AcqRel) {
                    return;
                }
                let window = window.clone();
                let _ = window.set_title("HappyMeasure — Stopping and saving…");
                spawn_blocking(move || {
                    let mut slot = session.child.lock().unwrap_or_else(|e| e.into_inner());
                    if let Some(engine) = slot.as_mut() {
                        match engine.request_shutdown() {
                            Ok(reply) if reply["ok"] != true => {
                                // A negative acknowledgement leaves stdin open. The
                                // operator can retry the backup or export elsewhere.
                                drop(slot);
                                let _ = window.set_title("HappyMeasure — Review before closing");
                                if let Some(dir) = &session.probe {
                                    if !reply["error"].as_str().unwrap_or("").contains("Backup failed")
                                        || std::fs::remove_file(dir.path().join("backups")).is_err() {
                                        window.app_handle().exit(1);
                                        return;
                                    }
                                    session.rejected.store(true, Ordering::Release);
                                }
                                session.closing.store(false, Ordering::Release);
                                if let Some(web) = window.get_webview_window("main") {
                                    let _ = web.eval("window.dispatchEvent(new Event('hm-close-blocked'))");
                                }
                                if session.probe.is_none() {
                                    alert(reply["error"].as_str().unwrap_or("Check the output and unsaved data."));
                                }
                                return;
                            }
                            Err(e) => alert(&format!("Lost the measurement engine. Verify output and saved data.\n{e}")),
                            Ok(_) => {}
                        }
                    }
                    if let Some(engine) = slot.take() {
                        if let Err(e) = engine.wait() {
                            alert(&format!("Check output on the instrument and verify saved data.\n{e}"));
                        }
                    }
                    drop(slot);
                    if let Some(panel) = window.get_webview_window("panel") {
                        let _ = panel.destroy();
                    }
                    if window.destroy().is_err() {
                        window.app_handle().exit(1);
                    }
                });
            }
        })
        .run(tauri::generate_context!())
        .map_err(|e| format!("Cannot start the desktop. Check the Microsoft Edge WebView2 Runtime.\n{e}"))?;
    if probe && !mounted.load(Ordering::Acquire) {
        return Err("WebView closed before recovery was verified.".into());
    }
    Ok(())
}

fn main() -> ExitCode {
    if std::env::args_os().nth(1).is_some_and(|arg| arg == "--engine-self-test") {
        return if engine::self_test().is_ok() { ExitCode::SUCCESS } else { ExitCode::FAILURE };
    }
    let probe = std::env::args_os().nth(1).is_some_and(|arg| arg == "--ui-self-test");
    if let Err(e) = run(probe) {
        if !probe {
            alert(&e);
        }
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}
