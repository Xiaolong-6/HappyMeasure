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
use tauri::{async_runtime::spawn_blocking, Manager, WindowEvent};

struct Session {
    child: Mutex<Option<Engine>>,
    closing: AtomicBool,
    probe: bool,
    mounted: Arc<AtomicBool>,
}

// Only an explicit packaged probe may close itself. A normal window
// continues to use the ordinary native CloseRequested path.
#[tauri::command]
async fn desktop_ready(window: tauri::Window, session: tauri::State<'_, Arc<Session>>) -> Result<(), String> {
    if session.probe && !session.mounted.swap(true, Ordering::AcqRel) {
        window.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn engine(state: tauri::State<'_, Arc<Session>>, request: Value) -> Result<Value, String> {
    let session = Arc::clone(state.inner());
    spawn_blocking(move || {
        let mut slot = session.child.lock().map_err(|_| "Engine transport failed")?;
        if session.closing.load(Ordering::Acquire) || request["op"] == "shutdown" {
            return Err("The native window manages shutdown.".into());
        }
        slot.as_mut().ok_or("Engine is closed")?.request(&request)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_file(window: tauri::Window, name: String, bytes: Vec<u8>) -> Result<Option<String>, String> {
    spawn_blocking(move || -> Result<Option<String>, String> {
        let suggested = Path::new(&name);
        let extension = suggested.extension().and_then(|s| s.to_str()).ok_or("Missing file format")?;
        if !matches!(extension, "csv" | "png" | "txt" | "json") || name.contains(['/', '\\', ':', '\0']) {
            return Err("Invalid export name or format".into());
        }
        let Some(path) = rfd::FileDialog::new()
            .set_parent(&window)
            .add_filter(extension.to_uppercase(), &[extension])
            .set_file_name(&name)
            .save_file()
        else {
            return Ok(None);
        };
        if !path.extension().and_then(|s| s.to_str()).is_some_and(|s| s.eq_ignore_ascii_case(extension)) {
            return Err(format!("Choose a .{extension} file."));
        }
        // Keep the original file if writing the replacement fails.
        let mut temporary = tempfile::NamedTempFile::new_in(path.parent().ok_or("Missing export folder")?)
            .map_err(|e| e.to_string())?;
        temporary.write_all(&bytes).map_err(|e| e.to_string())?;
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
    let session = Arc::new(Session {
        child: Mutex::new(Some(Engine::spawn()?)),
        closing: AtomicBool::new(false),
        probe,
        mounted: Arc::clone(&mounted),
    });
    tauri::Builder::default()
        .manage(session)
        .invoke_handler(tauri::generate_handler![engine, save_file, desktop_ready])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let session = Arc::clone(window.state::<Arc<Session>>().inner());
                if session.closing.swap(true, Ordering::AcqRel) {
                    return;
                }
                let window = window.clone();
                let _ = window.set_title("HappyMeasure — Stopping and saving…");
                spawn_blocking(move || {
                    let child = session.child.lock().unwrap_or_else(|e| e.into_inner()).take();
                    if let Some(engine) = child {
                        if let Err(e) = engine.shutdown() {
                            alert(&format!("Check output on the instrument and verify saved data.\n{e}"));
                        }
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
        return Err("WebView closed before measurement preview.".into());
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
