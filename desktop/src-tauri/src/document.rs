//! A live window owns exactly one document. Replacing it would lose the
//! launch token and trace offsets without running the native close handler.
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, WebviewWindow, WebviewWindowBuilder, Wry};

#[derive(Default)]
pub struct Document {
    // Used only to verify that the packaged WebView actually cancels reload.
    rejected: Arc<AtomicBool>,
}

impl Document {
    pub fn build(&self, builder: WebviewWindowBuilder<'_, Wry, AppHandle>) -> tauri::Result<()> {
        // A reopened panel is a new window and needs its own first navigation.
        let opened = AtomicBool::new(false);
        let rejected = Arc::clone(&self.rejected);
        builder
            .browser_accelerator_keys(false)
            .on_navigation(move |url| {
                if !matches!(
                    url.as_str(),
                    "http://tauri.localhost/" | "https://tauri.localhost/" | "tauri://localhost/"
                ) {
                    return false;
                }
                if opened.swap(true, Ordering::Relaxed) {
                    rejected.store(true, Ordering::Release);
                    return false;
                }
                true
            })
            .build()?;
        Ok(())
    }

    // Called off the UI thread only by the isolated simulator package probe.
    // Exercise WebView2's own Reload, bypassing the JavaScript event handlers.
    pub fn probe_reload(&self, webview: &WebviewWindow) -> Result<(), String> {
        self.rejected.store(false, Ordering::Release);
        webview.reload().map_err(|e| e.to_string())?;
        let deadline = Instant::now() + Duration::from_secs(5);
        while !self.rejected.load(Ordering::Acquire) {
            if Instant::now() >= deadline {
                return Err(format!("Reload guard failed for {}", webview.label()));
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        Ok(())
    }
}
