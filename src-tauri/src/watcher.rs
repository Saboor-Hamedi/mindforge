//! Lightweight zero-dependency workspace filesystem watcher.
//! Periodically snapshots file modification timestamps on a background thread
//! and emits `mindforge://fs-changed` whenever a file is created, modified, or removed.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime};
use tauri::{AppHandle, Emitter};

pub struct WatcherState {
    stop_flag: Mutex<Option<Arc<AtomicBool>>>,
}

impl Default for WatcherState {
    fn default() -> Self {
        Self {
            stop_flag: Mutex::new(None),
        }
    }
}

impl WatcherState {
    pub fn stop(&self) {
        if let Ok(mut guard) = self.stop_flag.lock() {
            if let Some(flag) = guard.take() {
                flag.store(true, Ordering::Release);
            }
        }
    }
}

fn should_ignore(name: &str) -> bool {
    matches!(
        name,
        "node_modules" | ".git" | "target" | "dist" | "build" | ".next" | ".vite" | "__pycache__" | ".venv" | "venv"
    )
}

fn collect_mtimes(root: &Path, out: &mut HashMap<String, SystemTime>, limit: usize) {
    if out.len() >= limit {
        return;
    }
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        if out.len() >= limit {
            return;
        }
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if should_ignore(&name) {
            continue;
        }
        if path.is_dir() {
            collect_mtimes(&path, out, limit);
        } else if let Ok(meta) = entry.metadata() {
            if let Ok(mtime) = meta.modified() {
                out.insert(path.to_string_lossy().to_string(), mtime);
            }
        }
    }
}

#[tauri::command]
pub fn watch_workspace_start(app: AppHandle, state: tauri::State<'_, WatcherState>, root_path: String) {
    state.stop();
    let root = PathBuf::from(root_path.trim());
    if !root.exists() || !root.is_dir() {
        return;
    }
    let stop = Arc::new(AtomicBool::new(false));
    if let Ok(mut guard) = state.stop_flag.lock() {
        *guard = Some(stop.clone());
    }
    thread::spawn(move || {
        let mut prev = HashMap::new();
        collect_mtimes(&root, &mut prev, 4000);
        while !stop.load(Ordering::Acquire) {
            thread::sleep(Duration::from_millis(1600));
            if stop.load(Ordering::Acquire) {
                break;
            }
            let mut next = HashMap::new();
            collect_mtimes(&root, &mut next, 4000);
            if next != prev {
                let _ = app.emit("mindforge://fs-changed", root.to_string_lossy().to_string());
                prev = next;
            }
        }
    });
}

#[tauri::command]
pub fn watch_workspace_stop(state: tauri::State<'_, WatcherState>) {
    state.stop();
}
