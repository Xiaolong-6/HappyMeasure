#![cfg_attr(windows, windows_subsystem = "windows")]

mod document;
mod engine;
mod update_feed;
mod updates;

use engine::Engine;
use serde_json::Value;
use std::{
    io::{BufRead, BufReader, Write},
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
    let session = app.state::<Arc<Session>>();
    let probe = session.probe.is_some();
    let init = format!("window.__hmPanel = '{channel}'; window.__hmProbe = {probe};");
    let panel = WebviewWindowBuilder::new(&app, "panel", WebviewUrl::App("index.html".into()))
        .initialization_script(init.as_str())
        .title("HappyMeasure · Front panel")
        .inner_size(640.0, 434.0)
        .min_inner_size(420.0, 336.0);
    session.panel_document.build(panel).map_err(|e| e.to_string())
}

struct Session {
    child: Mutex<Option<Engine>>,
    main_document: document::Document,
    panel_document: document::Document,
    closing: AtomicBool,
    updating: AtomicBool,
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
    } else {
        let main = window.get_webview_window("main").ok_or("Missing main window")?;
        let panel = window.get_webview_window("panel").ok_or("Missing panel")?;
        let session = Arc::clone(session.inner());
        spawn_blocking(move || {
            session.main_document.probe_reload(&main)?;
            session.panel_document.probe_reload(&panel)
        }).await.map_err(|e| e.to_string())??;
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
        if session.updating.load(Ordering::Acquire)
            && !matches!(request["op"].as_str(), Some("abort_start" | "stop" | "poll" | "recovery_state" | "preview")) {
            return Err("Update in progress. Try again after it finishes.".into());
        }
        if request["op"] == "shutdown" ||
            (session.closing.load(Ordering::Acquire) && request["op"] != "poll" && request["op"] != "stop" && request["op"] != "abort_start") {
            return Err("The native window manages shutdown.".into());
        }
        slot.as_mut().ok_or("Engine is closed")?.request(&request)
    })
    .await
    .map_err(|e| e.to_string())?
}

// Only the packaged, simulator-only probe can request this report. The host
// supplies the report path. Check the files independently after native writes.
#[tauri::command]
async fn scale_report(
    window: tauri::Window,
    state: tauri::State<'_, Arc<Session>>,
    import_ms: u64,
    web_scale: f64,
    css_width: u32,
    css_height: u32,
) -> Result<String, String> {
    let dir = state.probe.as_ref().ok_or("Outside package probe")?;
    if window.label() != "main" || import_ms == 0 {
        return Err("Invalid package measurement.".into());
    }
    let native_scale = window.scale_factor().map_err(|e| e.to_string())?;
    let size = window.inner_size().map_err(|e| e.to_string())?;
    if !web_scale.is_finite() || web_scale <= 0.0 || (web_scale - native_scale).abs() > 0.01
        || css_width == 0 || css_height == 0
        || (css_width as f64 * web_scale - size.width as f64).abs() > 2.0
        || (css_height as f64 * web_scale - size.height as f64).abs() > 2.0 {
        return Err("WebView and native window scaling disagree.".into());
    }
    let path = dir.path().join("scale.csv");
    spawn_blocking(move || -> Result<String, String> {
        let csv = std::fs::File::open(&path).map_err(|e| e.to_string())?;
        let mut lines = BufReader::new(csv).lines();
        if !lines.nth(4).is_some_and(|line| line.is_ok_and(|s| s.starts_with("Elapsed_s,"))) {
            return Err("Missing scale header.".into());
        }
        let mut rows = 0_u64;
        for line in lines {
            let line = line.map_err(|e| e.to_string())?;
            if line.split(',').count() != 3 { return Err("Invalid scale row.".into()); }
            rows += 1;
        }
        if rows != 1_000_000 { return Err("Incomplete scale export.".into()); }
        let svg = std::fs::read_to_string(path.with_extension("svg")).map_err(|e| e.to_string())?;
        let pdf = std::fs::read_to_string(path.with_extension("pdf")).map_err(|e| e.to_string())?;
        if !svg.starts_with("<svg ") || !svg.contains("<path ") || !svg.ends_with("</svg>")
            || svg.contains("<image") || !pdf.starts_with("%PDF-") || !pdf.contains(" l\n")
            || pdf.contains("/Subtype /Image") || !pdf.ends_with("%%EOF\n") {
            return Err("Invalid vector export from the large trace.".into());
        }
        // Only the probe's own two-row fixture comes back through this command.
        let workspace = path.with_extension("hmwork");
        if workspace.metadata().map_err(|e| e.to_string())?.len() > 65536 {
            return Err("Workspace probe unexpectedly large.".into());
        }
        let contents = std::fs::read_to_string(workspace).map_err(|e| e.to_string())?;
        if let Some(report) = std::env::var_os("HAPPYMEASURE_PROBE_RESULT") {
            let mut out = std::fs::File::create_new(report).map_err(|e| e.to_string())?;
            let result = serde_json::json!({
                "version": env!("CARGO_PKG_VERSION"), "rows": rows,
                "import_to_draw_ms": import_ms, "vector_exports": ["svg", "pdf"],
                "native_scale": native_scale, "web_scale": web_scale,
                "css_size": [css_width, css_height], "window_pixels": [size.width, size.height]
            });
            out.write_all(result.to_string().as_bytes()).map_err(|e| e.to_string())?;
        }
        Ok(contents)
    }).await.map_err(|e| e.to_string())?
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
        if !matches!(extension, "csv" | "png" | "svg" | "pdf" | "txt" | "json" | "hmwork") || name.contains(['/', '\\', ':', '\0']) {
            return Err("Invalid export name or format".into());
        }
        // The same native dialog and atomic writer serve CSV and workspace exports.
        // Only a bounded layout crosses the WebView, never a copy of the readings.
        let workspace = if extension == "hmwork" {
            if run_ids.is_none() || bytes.len() > 2 * 1024 * 1024 {
                return Err("Invalid workspace export.".into());
            }
            let layout: Value = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
            if !layout.is_object() {
                return Err("Missing workspace layout.".into());
            }
            Some(layout)
        } else {
            None
        };
        let path = if let Some(dir) = &session.probe {
            // The simulator-only package gate exercises the normal writers
            // against an isolated destination, without interacting with a user.
            match name.as_str() {
                "HappyMeasure-probe.csv" if run_ids.is_some() => dir.path().join("export.csv"),
                "HappyMeasure-scale.csv" if run_ids.is_some() => dir.path().join("scale.csv"),
                "HappyMeasure-scale.hmwork" if workspace.is_some() => dir.path().join("scale.hmwork"),
                "HappyMeasure-scale.svg" if run_ids.is_none() => dir.path().join("scale.svg"),
                "HappyMeasure-scale.pdf" if run_ids.is_none() => dir.path().join("scale.pdf"),
                _ => return Err("Unexpected test export.".into()),
            }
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
            if workspace.is_none() && (extension != "csv" || !bytes.is_empty()) {
                return Err("Invalid measurement export.".into());
            }
            // Only choose and open the destination in native code. Fetch the
            // readings after the dialog without holding the pipe while it is open.
            let mut slot = session.child.lock().map_err(|_| "Engine transport failed")?;
            if session.closing.load(Ordering::Acquire) {
                return Err("The main window is closing.".into());
            }
            slot.as_mut().ok_or("Engine is closed")?.export_records(&ids, workspace, &mut temporary)?;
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
    if updates::setup_in_progress() {
        return Err("Setup is in progress. Start HappyMeasure again when it finishes.".into());
    }
    let mounted = Arc::new(AtomicBool::new(false));
    let data = if probe {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        std::fs::write(dir.path().join("backups"), b"blocked").map_err(|e| e.to_string())?;
        Some(dir)
    } else { None };
    let session = Arc::new(Session {
        child: Mutex::new(Some(Engine::spawn(data.as_ref())?)),
        main_document: document::Document::default(),
        panel_document: document::Document::default(),
        closing: AtomicBool::new(false),
        updating: AtomicBool::new(false),
        probe: data,
        rejected: AtomicBool::new(false),
        mounted: Arc::clone(&mounted),
    });
    tauri::Builder::default()
        .manage(session)
        .setup(|app| {
            // The configured window has create=false so the guard is installed
            // before WebView2 starts its first navigation.
            let config = app.config().app.windows.iter().find(|w| w.label == "main")
                .ok_or("Missing main window configuration")?;
            let main = WebviewWindowBuilder::from_config(app.handle(), config)?;
            app.state::<Arc<Session>>().main_document.build(main)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![engine, save_file, desktop_ready, open_panel, probe_close, scale_report,
            updates::check_update, updates::install_update, updates::open_releases, updates::open_project_link,
            updates::open_device_manager])
        .on_window_event(|window, event| {
            if window.label() != "main" { return; }
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let session = Arc::clone(window.state::<Arc<Session>>().inner());
                if session.closing.swap(true, Ordering::AcqRel) {
                    return;
                }
                let window = window.clone();
                let _ = window.set_title("HappyMeasure — Stopping and checking unsaved data…");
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
    if std::env::args_os().nth(1).is_some_and(|arg| arg == "--verify-update") {
        return if std::env::args_os().nth(2)
            .is_some_and(|dir| update_feed::verify_candidate(Path::new(&dir))) {
            ExitCode::SUCCESS
        } else { ExitCode::FAILURE };
    }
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
