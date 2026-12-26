//! Native updates and shortcuts. No command accepts a file name or an arbitrary URL.
use crate::{engine::Engine, update_feed, Session};
use serde_json::{json, Value};
use std::{
    fs::{self, File},
    io::{Read, Write},
    path::{Path, PathBuf},
    process::Command,
    sync::{atomic::Ordering, Arc},
};
use tauri::{async_runtime::spawn_blocking, Manager};

const BUSY: &str = "Another operation is in progress. Try again when idle.";
const CLOSED: &str = "The measurement engine is unavailable. Restart HappyMeasure.";

fn folder() -> Option<PathBuf> {
    let path = std::env::current_exe().ok()?;
    let dir = path.parent()?;
    let expected = PathBuf::from(std::env::var_os("LOCALAPPDATA")?)
        .join("Programs")
        .join("HappyMeasure");
    if dir.canonicalize().ok()? != expected.canonicalize().ok()? {
        return None;
    }
    Some(dir.to_path_buf())
}

fn installed() -> bool {
    folder().is_some_and(|p| {
        fs::read_to_string(p.join("installed.flag"))
            .is_ok_and(|flag| flag.lines().next() == Some("HappyMeasure"))
    })
}

pub fn setup_in_progress() -> bool {
    folder().is_some_and(|dir| dir.with_extension("installing").exists())
}

fn authorize(window: &tauri::Window, session: &Session) -> Result<(), String> {
    if window.label() != "main" || session.probe.is_some() {
        return Err("This action is available only in the main window.".into());
    }
    if session.closing.load(Ordering::Acquire) || session.updating.load(Ordering::Acquire) {
        return Err(BUSY.into());
    }
    Ok(())
}

#[tauri::command]
pub async fn check_update(
    window: tauri::Window,
    state: tauri::State<'_, Arc<Session>>,
) -> Result<Value, String> {
    authorize(&window, &state)?;
    spawn_blocking(|| update_feed::check(installed()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn open_releases(
    window: tauri::Window,
    state: tauri::State<'_, Arc<Session>>,
) -> Result<(), String> {
    authorize(&window, &state)?;
    open_in_browser(update_feed::RELEASES)
}

// Only a fixed identifier crosses IPC. Never append data from the renderer.
fn project_url(project: &str) -> Result<&'static str, String> {
    match project {
        "repository" => Ok("https://github.com/Xiaolong-6/HappyMeasure"),
        "guide" => Ok("https://github.com/Xiaolong-6/HappyMeasure/blob/main/docs/REACT_DESKTOP.md"),
        "fitter" => Ok("https://xiaolong-6.github.io/HM-IV-Fitter/"),
        "map" => Ok("https://xiaolong-6.github.io/HM-Map-Reconstruction/"),
        "ftdi" => Ok("https://ftdichip.com/drivers/vcp-drivers/"),
        "prolific" => Ok("https://www.prolific.com.tw/en/products/smart-i-o-solution-en/usb-1-1-to-uart-serial-printer/"),
        "wch" => Ok("https://www.wch-ic.com/downloads/CH341SER_EXE.html"),
        "silabs" => Ok("https://www.silabs.com/software-and-tools/usb-to-uart-bridge-vcp-drivers?tab=downloads"),
        _ => Err("Unknown project.".into()),
    }
}

#[tauri::command]
pub async fn open_project_link(
    window: tauri::Window,
    state: tauri::State<'_, Arc<Session>>,
    project: String,
) -> Result<(), String> {
    authorize(&window, &state)?;
    open_in_browser(project_url(&project)?)
}

// Resolve system executables through Windows itself. Neither the inherited
// environment (PATH, SystemRoot) nor a portable folder selects the program.
#[cfg(windows)]
fn system_directory() -> Option<PathBuf> {
    use std::{ffi::OsString, os::windows::ffi::OsStringExt};

    #[link(name = "kernel32")]
    extern "system" {
        fn GetSystemDirectoryW(buffer: *mut u16, size: u32) -> u32;
    }

    let mut buffer = [0u16; 260];
    // SAFETY: the buffer is writable for exactly the number of UTF-16 units
    // passed. A zero result or a required size that does not fit is rejected.
    let len = unsafe { GetSystemDirectoryW(buffer.as_mut_ptr(), buffer.len() as u32) } as usize;
    if len == 0 || len >= buffer.len() {
        return None;
    }
    let dir = PathBuf::from(OsString::from_wide(&buffer[..len]));
    dir.is_absolute().then_some(dir)
}

#[cfg(not(windows))]
fn system_directory() -> Option<PathBuf> {
    None
}

fn open_in_browser(url: &'static str) -> Result<(), String> {
    let system = system_directory().ok_or("Windows folder unavailable.")?;
    let root = system.parent().ok_or("Windows folder unavailable.")?;
    Command::new(root.join("explorer.exe"))
        .current_dir(root)
        .arg(url)
        .spawn()
        .map_err(|_| "Cannot open the default browser.")?;
    Ok(())
}

fn device_manager_command() -> Option<Command> {
    let system = system_directory()?;
    let mut command = Command::new(system.join("mmc.exe"));
    command.current_dir(&system).arg(system.join("devmgmt.msc"));
    Some(command)
}

#[tauri::command]
pub async fn open_device_manager(
    window: tauri::Window,
    state: tauri::State<'_, Arc<Session>>,
) -> Result<(), String> {
    authorize(&window, &state)?;
    const FAILED: &str = "Cannot open Device Manager. Search for Device Manager in Windows Start.";
    device_manager_command().ok_or(FAILED)?.spawn().map_err(|_| FAILED)?;
    Ok(())
}

fn acknowledged(reply: Value) -> Result<(), String> {
    if reply["ok"] == true {
        Ok(())
    } else {
        Err(reply["error"].as_str().unwrap_or(BUSY).to_owned())
    }
}

fn ready(engine: &mut Engine) -> Result<(), String> {
    acknowledged(engine.request(&json!({"id":"native-check-update","op":"update_ready"}))?)
}

fn cache_dir(window: &tauri::Window) -> Result<PathBuf, String> {
    let dir = window
        .app_handle()
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("updates");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    // Clean only our own old, single-file setup downloads. Never traverse a
    // folder or delete a different user's files in a shared temp directory.
    if let Ok(files) = fs::read_dir(&dir) {
        for entry in files.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if name.starts_with("hm-setup-")
                && name.ends_with(".exe")
                && entry
                    .metadata()
                    .and_then(|m| m.modified())
                    .is_ok_and(|mtime| mtime.elapsed().is_ok_and(|age| age.as_secs() > 86400))
            {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
    Ok(dir)
}

fn stage(dir: &Path, bytes: &[u8]) -> Result<(tempfile::TempPath, File), String> {
    let mut tmp = tempfile::Builder::new()
        .prefix("hm-setup-")
        .suffix(".exe")
        .tempfile_in(dir)
        .map_err(|e| e.to_string())?;
    tmp.write_all(bytes)
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    let path = tmp.into_temp_path();
    let mut options = File::options();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // Hold read sharing only until the verified installer is executing.
        options.share_mode(1);
    }
    let mut locked = options.open(&path).map_err(|e| e.to_string())?;
    let mut stored = Vec::new();
    (&mut locked)
        .take(bytes.len() as u64 + 1)
        .read_to_end(&mut stored)
        .map_err(|e| e.to_string())?;
    if stored != bytes {
        return Err("Installer changed on disk. Try again.".into());
    }
    Ok((path, locked))
}

fn handoff(window: &tauri::Window, session: &Session, version: &str) -> Result<(), String> {
    if !installed() || setup_in_progress() {
        return Err("Use the installed desktop to update.".into());
    }
    {
        let mut slot = session.child.lock().map_err(|_| CLOSED)?;
        ready(slot.as_mut().ok_or(CLOSED)?)?;
    }
    // No serial or application lock during a network operation. A normal
    // user close can still win the race and cancel this installation.
    let bytes = update_feed::download(version)?;
    let (path, _lock) = stage(&cache_dir(window)?, &bytes)?;
    drop(bytes);
    let mut slot = session.child.lock().map_err(|_| CLOSED)?;
    let engine = slot.as_mut().ok_or(CLOSED)?;
    ready(engine)?;
    if session.closing.swap(true, Ordering::AcqRel) {
        return Err(BUSY.into());
    }
    let result = (|| -> Result<(), String> {
        acknowledged(slot.as_mut().ok_or(CLOSED)?.request_shutdown()?)?;
        slot.take().ok_or(CLOSED)?.wait()?;
        Command::new(&path).arg("/UPDATE").spawn().map_err(|_| {
            "Unable to launch setup. Check Windows permissions or install manually."
        })?;
        let _ = path.keep();
        Ok(())
    })();
    if let Err(error) = result {
        if slot.is_none() {
            *slot = Engine::spawn(None).ok();
        }
        let missing = slot.is_none();
        drop(slot);
        session.closing.store(false, Ordering::Release);
        if let Some(web) = window.get_webview_window("main") {
            let _ = web.eval("window.dispatchEvent(new Event('hm-close-blocked'))");
        }
        return Err(if missing { CLOSED.to_string() } else { error });
    }
    drop(slot);
    // Setup waits for both executables to be released before replacing files.
    window.app_handle().exit(0);
    Ok(())
}

#[tauri::command]
pub async fn install_update(
    window: tauri::Window,
    state: tauri::State<'_, Arc<Session>>,
    version: String,
) -> Result<(), String> {
    authorize(&window, &state)?;
    let session = Arc::clone(state.inner());
    spawn_blocking(move || {
        if session.updating.swap(true, Ordering::AcqRel) {
            return Err(BUSY.into());
        }
        let result = handoff(&window, &session, &version);
        session.updating.store(false, Ordering::Release);
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn browser_targets_are_fixed_project_ids() {
        assert_eq!(
            project_url("repository").unwrap(),
            "https://github.com/Xiaolong-6/HappyMeasure"
        );
        assert_eq!(
            project_url("guide").unwrap(),
            "https://github.com/Xiaolong-6/HappyMeasure/blob/main/docs/REACT_DESKTOP.md"
        );
        assert_eq!(
            project_url("fitter").unwrap(),
            "https://xiaolong-6.github.io/HM-IV-Fitter/"
        );
        assert_eq!(
            project_url("map").unwrap(),
            "https://xiaolong-6.github.io/HM-Map-Reconstruction/"
        );
        for key in [
            "",
            "map?file=sample",
            "https://example.com",
            "file:///sample",
        ] {
            assert!(project_url(key).is_err());
        }
    }

    #[test]
    fn driver_shortcuts_only_accept_fixed_vendor_ids() {
        assert_eq!(
            project_url("ftdi").unwrap(),
            "https://ftdichip.com/drivers/vcp-drivers/"
        );
        assert_eq!(
            project_url("prolific").unwrap(),
            "https://www.prolific.com.tw/en/products/smart-i-o-solution-en/usb-1-1-to-uart-serial-printer/"
        );
        assert_eq!(
            project_url("wch").unwrap(),
            "https://www.wch-ic.com/downloads/CH341SER_EXE.html"
        );
        assert_eq!(
            project_url("silabs").unwrap(),
            "https://www.silabs.com/software-and-tools/usb-to-uart-bridge-vcp-drivers?tab=downloads"
        );
        for key in ["ftdi?port=COM8", "prolific/..", "wch.exe", "silabs ", "devmgmt.msc"] {
            assert!(project_url(key).is_err());
        }
    }

    #[test]
    fn device_manager_is_a_fixed_system_console() {
        // Inspect the planned command only. CI never opens the console.
        #[cfg(windows)]
        {
            let system = system_directory().unwrap();
            let command = device_manager_command().unwrap();
            assert!(system.is_absolute());
            assert_eq!(command.get_current_dir(), Some(system.as_path()));
            assert_eq!(command.get_program(), system.join("mmc.exe").as_os_str());
            let mut args = command.get_args();
            assert_eq!(args.next(), Some(system.join("devmgmt.msc").as_os_str()));
            assert_eq!(args.next(), None);
        }
        #[cfg(not(windows))]
        assert!(device_manager_command().is_none());
    }

    #[test]
    fn staged_bytes_match_and_cancel_is_clean() {
        let dir = tempfile::tempdir().unwrap();
        let (path, guard) = stage(dir.path(), b"verified").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"verified");
        drop(guard);
        drop(path);
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    }
}
