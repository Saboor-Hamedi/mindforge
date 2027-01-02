mod github_auth;
mod lsp;
mod pty;
mod recorder;
mod watcher;

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tauri::{Emitter, Manager};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

/// Creates a `Command` that never flashes a Windows console window in the desktop GUI app.
fn hidden_command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeFsEntry {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub content: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellExecResult {
    pub ok: bool,
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeSystemInfo {
    pub os: String,
    pub arch: String,
    pub app_data_dir: String,
    pub cwd: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PythonEnvInfo {
    pub id: String,
    pub name: String,
    pub kind: String, // "conda" | "venv" | "system"
    pub path: String,
    pub version: Option<String>,
}

fn should_skip_dir(name: &str) -> bool {
    matches!(
        name,
        "node_modules"
            | ".git"
            | "target"
            | "dist"
            | "build"
            | "out"
            | ".next"
            | ".nuxt"
            | ".svelte-kit"
            | ".vite"
            | ".turbo"
            | ".cache"
            | "coverage"
            | ".idea"
            | "__pycache__"
            | ".venv"
            | "venv"
            | "env"
            | "gen"
    )
}

fn should_skip_file(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    if matches!(
        lower.as_str(),
        "package-lock.json" | "cargo.lock" | "pnpm-lock.yaml" | "yarn.lock" | "bun.lockb"
    ) {
        return true;
    }
    matches!(
        Path::new(&lower).extension().and_then(|e| e.to_str()),
        Some(
            "png"
                | "jpg"
                | "jpeg"
                | "gif"
                | "ico"
                | "icns"
                | "webp"
                | "bmp"
                | "woff"
                | "woff2"
                | "ttf"
                | "otf"
                | "pdf"
                | "zip"
                | "gz"
                | "tar"
                | "7z"
                | "exe"
                | "dll"
                | "so"
                | "dylib"
                | "rlib"
                | "wasm"
                | "sqlite"
                | "db"
                | "db-wal"
                | "db-shm"
                | "map"
                | "mp3"
                | "mp4"
                | "wav"
                | "avi"
        )
    )
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PathInspectResult {
    pub exists: bool,
    pub is_dir: bool,
    pub path: String,
    pub parent_dir: String,
    pub name: String,
}

#[tauri::command]
fn inspect_fs_path(target_path: String) -> Result<PathInspectResult, String> {
    let p = PathBuf::from(&target_path);
    let exists = p.exists();
    let is_dir = p.is_dir();
    let name = p
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| target_path.clone());
    let parent_dir = p
        .parent()
        .map(|par| par.to_string_lossy().to_string())
        .unwrap_or_default();
    Ok(PathInspectResult {
        exists,
        is_dir,
        path: target_path,
        parent_dir,
        name,
    })
}

fn collect_entries_recursive(
    root: &Path,
    current: &Path,
    out: &mut Vec<NativeFsEntry>,
    max_files: usize,
) -> Result<(), String> {
    if out.len() >= max_files {
        return Ok(());
    }
    let read_dir = match fs::read_dir(current) {
        Ok(rd) => rd,
        Err(_) => {
            // Skip unreadable/locked subdirectories instead of aborting the whole workspace load
            return Ok(());
        }
    };
    for entry_res in read_dir {
        if out.len() >= max_files {
            break;
        }
        let Ok(entry) = entry_res else { continue };
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let Ok(meta) = entry.metadata() else { continue };
        let rel = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");

        if meta.is_dir() {
            if should_skip_dir(&name) {
                continue;
            }
            out.push(NativeFsEntry {
                path: rel,
                name,
                is_dir: true,
                content: None,
            });
            let _ = collect_entries_recursive(root, &path, out, max_files);
        } else if meta.is_file() {
            // Always list every file in the Explorer tree (including .png, .ico, .svg, lockfiles)
            // so folders like src-tauri/icons/android/mipmap-* never appear empty; only skip
            // eagerly reading binary/huge file contents into memory.
            let content = if !should_skip_file(&name) && meta.len() <= 256 * 1024 {
                fs::read_to_string(&path)
                    .ok()
                    .map(|s| s.replace("\r\n", "\n").replace('\r', "\n"))
            } else {
                None
            };
            out.push(NativeFsEntry {
                path: rel,
                name,
                is_dir: false,
                content,
            });
        }
    }
    Ok(())
}

#[tauri::command]
fn get_system_info(app: tauri::AppHandle) -> Result<NativeSystemInfo, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| String::from("~/.config/mindforge"));
    let cwd = std::env::current_dir()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| String::from("."));
    Ok(NativeSystemInfo {
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        app_data_dir,
        cwd,
    })
}

#[tauri::command]
async fn read_workspace_dir(root_path: String) -> Result<Vec<NativeFsEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(&root_path);
        if !root.exists() || !root.is_dir() {
            return Err(format!("Directory does not exist: {}", root_path));
        }
        let mut entries = Vec::new();
        collect_entries_recursive(&root, &root, &mut entries, 2000)?;
        Ok(entries)
    })
    .await
    .map_err(|e| format!("Failed reading workspace: {}", e))?
}

#[tauri::command]
fn read_text_file(file_path: String) -> Result<String, String> {
    fs::read_to_string(&file_path)
        .map(|s| s.replace("\r\n", "\n").replace('\r', "\n"))
        .map_err(|e| format!("Unable to read {}: {}", file_path, e))
}

#[tauri::command]
fn write_text_file(file_path: String, content: String) -> Result<(), String> {
    let p = PathBuf::from(&file_path);
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Unable to create parent dir: {}", e))?;
    }
    fs::write(&p, content).map_err(|e| format!("Unable to write {}: {}", file_path, e))
}

#[tauri::command]
fn delete_fs_path(target_path: String) -> Result<(), String> {
    let p = PathBuf::from(&target_path);
    if p.is_dir() {
        fs::remove_dir_all(&p).map_err(|e| e.to_string())
    } else if p.exists() {
        fs::remove_file(&p).map_err(|e| e.to_string())
    } else {
        Ok(())
    }
}

#[tauri::command]
fn create_dir_path(dir_path: String) -> Result<(), String> {
    fs::create_dir_all(&dir_path).map_err(|e| format!("Unable to create directory {}: {}", dir_path, e))
}

#[tauri::command]
fn rename_fs_path(from_path: String, to_path: String) -> Result<(), String> {
    let dest = PathBuf::from(&to_path);
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Unable to create parent dir: {}", e))?;
    }
    fs::rename(&from_path, &dest).map_err(|e| format!("Unable to rename {} -> {}: {}", from_path, to_path, e))
}

#[tauri::command]
fn pick_folder_dialog() -> Result<Option<String>, String> {
    let picked = rfd::FileDialog::new()
        .set_title("Select Project Folder")
        .pick_folder();
    Ok(picked.map(|p| p.to_string_lossy().to_string()))
}

#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err(String::from("Empty path"));
    }
    #[cfg(target_os = "windows")]
    {
        // Windows explorer.exe strictly requires backslashes (`\`); forward slashes fail silently.
        let win_path = trimmed.replace('/', "\\");
        let p = Path::new(&win_path);
        if p.is_file() {
            Command::new("explorer.exe")
                .args(["/select,", &win_path])
                .spawn()
                .map_err(|e| format!("Failed to open File Explorer: {e}"))?;
        } else {
            let dir = if p.is_dir() {
                win_path
            } else {
                p.parent()
                    .map(|par| par.to_string_lossy().to_string())
                    .unwrap_or(win_path)
            };
            Command::new("explorer.exe")
                .arg(dir)
                .spawn()
                .map_err(|e| format!("Failed to open File Explorer: {e}"))?;
        }
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        let p = Path::new(trimmed);
        if p.is_file() {
            Command::new("open")
                .args(["-R", trimmed])
                .spawn()
                .map_err(|e| format!("Failed to open Finder: {e}"))?;
        } else {
            Command::new("open")
                .arg(trimmed)
                .spawn()
                .map_err(|e| format!("Failed to open Finder: {e}"))?;
        }
        return Ok(());
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        let p = Path::new(trimmed);
        let dir = if p.is_file() {
            p.parent().map(|par| par.to_string_lossy().to_string()).unwrap_or_else(|| trimmed.to_string())
        } else {
            trimmed.to_string()
        };
        Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {e}"))?;
        return Ok(());
    }
}

fn python_exe_in_env(dir: &Path) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let candidates = [dir.join("python.exe"), dir.join("Scripts").join("python.exe")];
    #[cfg(not(target_os = "windows"))]
    let candidates = [dir.join("bin").join("python3"), dir.join("bin").join("python")];
    candidates.into_iter().find(|p| p.exists())
}

fn probe_python_version(exe: &Path) -> Option<String> {
    let out = hidden_command(exe).arg("--version").output().ok()?;
    let text = if out.stdout.is_empty() {
        String::from_utf8_lossy(&out.stderr).trim().to_string()
    } else {
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    };
    if text.is_empty() { None } else { Some(text) }
}

#[tauri::command]
async fn detect_python_envs(workspace_root: Option<String>) -> Result<Vec<PythonEnvInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut envs: Vec<PythonEnvInfo> = Vec::new();
        let mut seen = std::collections::HashSet::new();

        let mut push_env = |name: String, kind: &str, exe: PathBuf| {
            let key = exe.to_string_lossy().to_lowercase();
            if seen.contains(&key) {
                return;
            }
            seen.insert(key.clone());
            let version = probe_python_version(&exe);
            envs.push(PythonEnvInfo {
                id: format!("{}:{}", kind, name),
                name,
                kind: kind.to_string(),
                path: exe.to_string_lossy().to_string(),
                version,
            });
        };

        // 1. Project-local venvs (.venv, venv, env)
        if let Some(root) = workspace_root {
            let root_path = PathBuf::from(&root);
            for folder in [".venv", "venv", "env"] {
                if let Some(exe) = python_exe_in_env(&root_path.join(folder)) {
                    push_env(folder.to_string(), "venv", exe);
                }
            }
        }

        // 2. Active CONDA_PREFIX
        if let Ok(prefix) = std::env::var("CONDA_PREFIX") {
            let p = PathBuf::from(&prefix);
            if let Some(exe) = python_exe_in_env(&p) {
                let name = p
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_else(|| "conda-active".to_string());
                push_env(name, "conda", exe);
            }
        }

        // 3. Common Anaconda / Miniconda / Miniforge install locations
        let home = std::env::var("USERPROFILE")
            .or_else(|_| std::env::var("HOME"))
            .unwrap_or_default();
        let mut conda_roots: Vec<PathBuf> = Vec::new();
        if !home.is_empty() {
            let h = PathBuf::from(&home);
            for d in ["anaconda3", "miniconda3", "miniforge3", "mambaforge", "Anaconda3", "Miniconda3"] {
                conda_roots.push(h.join(d));
            }
        }
        #[cfg(target_os = "windows")]
        {
            for d in [r"C:\ProgramData\anaconda3", r"C:\ProgramData\miniconda3", r"C:\Anaconda3", r"C:\Miniconda3"] {
                conda_roots.push(PathBuf::from(d));
            }
        }
        for root in conda_roots {
            if let Some(exe) = python_exe_in_env(&root) {
                push_env("base".to_string(), "conda", exe);
            }
            let envs_dir = root.join("envs");
            if let Ok(rd) = fs::read_dir(&envs_dir) {
                for entry in rd.flatten() {
                    let p = entry.path();
                    if p.is_dir() {
                        if let Some(exe) = python_exe_in_env(&p) {
                            let name = entry.file_name().to_string_lossy().to_string();
                            push_env(name, "conda", exe);
                        }
                    }
                }
            }
        }

        // 4. System Python fallback
        #[cfg(target_os = "windows")]
        let sys_bins = ["python", "py"];
        #[cfg(not(target_os = "windows"))]
        let sys_bins = ["python3", "python"];
        for bin in sys_bins {
            let p = PathBuf::from(bin);
            if probe_python_version(&p).is_some() {
                push_env(bin.to_string(), "system", p);
                break;
            }
        }

        Ok(envs)
    })
    .await
    .map_err(|e| format!("Failed detecting Python environments: {}", e))?
}

#[tauri::command]
async fn run_python_script(
    python_path: Option<String>,
    script_path: Option<String>,
    code: Option<String>,
    cwd: Option<String>,
) -> Result<ShellExecResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "windows")]
        let exe = python_path.unwrap_or_else(|| "python".to_string());
        #[cfg(not(target_os = "windows"))]
        let exe = python_path.unwrap_or_else(|| "python3".to_string());

        let mut cmd = hidden_command(&exe);
        if let Some(sp) = script_path.filter(|s| !s.trim().is_empty() && Path::new(s).exists()) {
            cmd.arg(sp);
        } else if let Some(src) = code {
            cmd.args(["-c", &src]);
        } else {
            return Err("No Python script path or source code provided.".to_string());
        }

        if let Some(dir) = cwd.filter(|d| !d.trim().is_empty() && Path::new(d).is_dir()) {
            cmd.current_dir(dir);
        }

        let output = cmd.output().map_err(|e| format!("Failed to start Python ({}): {}", exe, e))?;
        Ok(ShellExecResult {
            ok: output.status.success(),
            exit_code: output.status.code().unwrap_or(-1),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        })
    })
    .await
    .map_err(|e| format!("Python task failed: {}", e))?
}

#[tauri::command]
async fn run_shell_command(command: String, cwd: Option<String>) -> Result<ShellExecResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "windows")]
        let mut cmd = {
            let git_bash_candidates = [
                r"C:\Program Files\Git\bin\bash.exe",
                r"C:\Program Files (x86)\Git\bin\bash.exe",
            ];
            if let Some(bash) = git_bash_candidates.iter().find(|p| Path::new(p).exists()) {
                let mut c = hidden_command(bash);
                c.args(["-lc", &command]);
                c
            } else {
                let mut c = hidden_command("cmd");
                c.args(["/C", &command]);
                c
            }
        };

        #[cfg(not(target_os = "windows"))]
        let mut cmd = {
            let mut c = Command::new("sh");
            c.args(["-lc", &command]);
            c
        };

        if let Some(dir) = cwd {
            if !dir.trim().is_empty() && Path::new(&dir).is_dir() {
                cmd.current_dir(dir);
            }
        }

        let output = cmd.output().map_err(|e| format!("Failed to spawn shell: {}", e))?;
        Ok(ShellExecResult {
            ok: output.status.success(),
            exit_code: output.status.code().unwrap_or(-1),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        })
    })
    .await
    .map_err(|e| format!("Shell task failed: {}", e))?
}

/// Direct, zero-shell-overhead `git` runner (avoids slow `bash -lc` / Oh My Posh startup on Windows).
#[tauri::command]
async fn run_git_command(args: Vec<String>, cwd: Option<String>) -> Result<ShellExecResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = hidden_command("git");
        cmd.args(&args);
        cmd.env("GIT_TERMINAL_PROMPT", "0");
        if let Some(dir) = cwd {
            if !dir.trim().is_empty() && Path::new(&dir).is_dir() {
                cmd.current_dir(dir);
            }
        }
        let output = cmd.output().map_err(|e| format!("Failed to spawn git: {}", e))?;
        Ok(ShellExecResult {
            ok: output.status.success(),
            exit_code: output.status.code().unwrap_or(-1),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        })
    })
    .await
    .map_err(|e| format!("Git task failed: {}", e))?
}

/// Open a local HTML file or HTTP preview URL in the system's default web browser.
/// On Windows, uses `rundll32 url.dll,FileProtocolHandler` (with `explorer.exe` / `cmd /C start` fallback)
/// so paths with spaces, `&`, or Unicode characters open reliably without console flashes or escaping bugs.
#[tauri::command]
async fn open_in_browser(target: String) -> Result<(), String> {
    let trimmed = target.trim().to_string();
    if trimmed.is_empty() {
        return Err(String::from("Empty browser target"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let is_url = trimmed.starts_with("http://")
            || trimmed.starts_with("https://")
            || trimmed.starts_with("file://");
        if !is_url && !Path::new(&trimmed).exists() {
            return Err(format!("HTML file not found: {}", trimmed));
        }

        #[cfg(target_os = "windows")]
        let status = {
            let url_arg = if is_url {
                trimmed.clone()
            } else {
                let norm = trimmed.replace('\\', "/");
                if norm.starts_with('/') {
                    format!("file://{}", norm)
                } else {
                    format!("file:///{}", norm)
                }
            };
            let first = hidden_command("rundll32.exe")
                .args(["url.dll,FileProtocolHandler", &url_arg])
                .status();
            match first {
                Ok(s) if s.success() => Ok(s),
                _ => {
                    if !is_url {
                        let exp = hidden_command("explorer.exe").arg(&trimmed).status();
                        if exp.is_ok() {
                            exp
                        } else {
                            hidden_command("cmd")
                                .args(["/C", "start", "", &trimmed])
                                .status()
                        }
                    } else {
                        hidden_command("cmd")
                            .args(["/C", "start", "", &trimmed])
                            .status()
                    }
                }
            }
        };

        #[cfg(target_os = "macos")]
        let status = Command::new("open").arg(&trimmed).status();

        #[cfg(all(unix, not(target_os = "macos")))]
        let status = Command::new("xdg-open").arg(&trimmed).status();

        match status {
            Ok(s) if s.success() => Ok(()),
            Ok(s) => Err(format!("Browser launcher exited with code {:?}", s.code())),
            Err(e) => Err(format!("Failed to launch browser: {}", e)),
        }
    })
    .await
    .map_err(|e| format!("Browser task failed: {}", e))?
}

fn get_mindforge_app_config_path(app: &tauri::AppHandle) -> PathBuf {
    if let Ok(home) = app.path().home_dir() {
        return home.join(".mindforge").join("appData").join("app_config.json");
    }
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from(".mindforge"))
        .join("app_config.json")
}

fn get_mindforge_history_path(app: &tauri::AppHandle) -> PathBuf {
    if let Ok(home) = app.path().home_dir() {
        return home
            .join(".mindforge")
            .join("appData")
            .join("history")
            .join("snapshots.json");
    }
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from(".mindforge"))
        .join("history")
        .join("snapshots.json")
}

#[tauri::command]
fn read_file_history(app: tauri::AppHandle) -> Result<String, String> {
    let path = get_mindforge_history_path(&app);
    match fs::read_to_string(&path) {
        Ok(raw) => Ok(raw),
        Err(_) => Ok(String::from("{}")),
    }
}

#[tauri::command]
async fn write_file_history(app: tauri::AppHandle, json: String) -> Result<String, String> {
    let path = get_mindforge_history_path(&app);
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Failed creating history dir: {}", e))?;
        }
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, json.as_bytes()).map_err(|e| format!("Failed writing history temp: {}", e))?;
        if fs::rename(&tmp, &path).is_err() {
            fs::write(&path, json.as_bytes()).map_err(|e| format!("Failed writing history: {}", e))?;
            let _ = fs::remove_file(&tmp);
        }
        Ok(path.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("History write task failed: {}", e))?
}

fn get_mindforge_appdata_file_path(app: &tauri::AppHandle, name: &str) -> Result<PathBuf, String> {
    if !matches!(name, "settings.json" | "keybindings.json" | "themes.json" | "state.json") {
        return Err(format!("Unsupported AppData file: {name}"));
    }
    if let Ok(home) = app.path().home_dir() {
        return Ok(home.join(".mindforge").join("appData").join(name));
    }
    Ok(app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from(".mindforge"))
        .join(name))
}

#[tauri::command]
fn read_appdata_file(app: tauri::AppHandle, name: String) -> Result<String, String> {
    let path = get_mindforge_appdata_file_path(&app, &name)?;
    let fallback = || {
        if name == "keybindings.json" || name == "themes.json" {
            String::from("[]")
        } else {
            String::from("{}")
        }
    };
    if let Ok(raw) = fs::read_to_string(&path) {
        if !raw.trim().is_empty() {
            return Ok(raw);
        }
    }
    // Recover automatically from .bak if primary file is missing or 0-byte truncated
    let bak = path.with_extension("json.bak");
    if let Ok(raw_bak) = fs::read_to_string(&bak) {
        if !raw_bak.trim().is_empty() {
            return Ok(raw_bak);
        }
    }
    Ok(fallback())
}

#[tauri::command]
async fn write_appdata_file(
    app: tauri::AppHandle,
    name: String,
    content: String,
) -> Result<String, String> {
    let path = get_mindforge_appdata_file_path(&app, &name)?;
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed creating appData dir: {e}"))?;
        }
        // Keep a .bak snapshot of the last non-empty file before overwriting
        if let Ok(existing) = fs::read_to_string(&path) {
            if !existing.trim().is_empty() {
                let bak = path.with_extension("json.bak");
                let _ = fs::write(&bak, existing.as_bytes());
            }
        }
        // Unique temp filename prevents races between concurrent writes or multiple windows
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let tmp = path.with_extension(format!("json.{}.{}.tmp", std::process::id(), nanos));
        fs::write(&tmp, content.as_bytes())
            .map_err(|e| format!("Failed writing temp file: {e}"))?;
        if fs::rename(&tmp, &path).is_err() {
            fs::write(&path, content.as_bytes())
                .map_err(|e| format!("Failed writing file: {e}"))?;
            let _ = fs::remove_file(&tmp);
        }
        Ok(path.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("AppData write task failed: {e}"))?
}

#[tauri::command]
fn read_app_config(app: tauri::AppHandle) -> Result<String, String> {
    let path = get_mindforge_app_config_path(&app);
    match fs::read_to_string(&path) {
        Ok(raw) => Ok(raw),
        Err(_) => Ok(String::from("{}")),
    }
}

fn get_mindforge_home(app: &tauri::AppHandle) -> PathBuf {
    if let Ok(home) = app.path().home_dir() {
        return home.join(".mindforge");
    }
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from(".mindforge"))
}

fn safe_storage_segment(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        .collect();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        String::from("default")
    } else {
        cleaned.chars().take(96).collect()
    }
}

fn atomic_write_bytes(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed creating dir {:?}: {}", parent, e))?;
    }
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, bytes).map_err(|e| format!("Failed writing temp {:?}: {}", tmp, e))?;
    if fs::rename(&tmp, path).is_err() {
        fs::write(path, bytes).map_err(|e| format!("Failed writing {:?}: {}", path, e))?;
        let _ = fs::remove_file(&tmp);
    }
    Ok(())
}

#[tauri::command]
async fn read_workspace_state(app: tauri::AppHandle, workspace_hash: String) -> Result<String, String> {
    let path = get_mindforge_home(&app)
        .join("workspaceStorage")
        .join(safe_storage_segment(&workspace_hash))
        .join("state.json");
    tauri::async_runtime::spawn_blocking(move || match fs::read_to_string(&path) {
        Ok(raw) => Ok(raw),
        Err(_) => Ok(String::from("{}")),
    })
    .await
    .map_err(|e| format!("Workspace state read failed: {}", e))?
}

#[tauri::command]
async fn write_workspace_state(
    app: tauri::AppHandle,
    workspace_hash: String,
    json: String,
) -> Result<String, String> {
    let path = get_mindforge_home(&app)
        .join("workspaceStorage")
        .join(safe_storage_segment(&workspace_hash))
        .join("state.json");
    tauri::async_runtime::spawn_blocking(move || {
        atomic_write_bytes(&path, json.as_bytes())?;
        Ok(path.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("Workspace state write failed: {}", e))?
}

#[tauri::command]
async fn read_extensions_manifest(app: tauri::AppHandle) -> Result<String, String> {
    let path = get_mindforge_home(&app)
        .join("extensions")
        .join("extensions.json");
    tauri::async_runtime::spawn_blocking(move || match fs::read_to_string(&path) {
        Ok(raw) => Ok(raw),
        Err(_) => Ok(String::from("[]")),
    })
    .await
    .map_err(|e| format!("Extensions manifest read failed: {}", e))?
}

#[tauri::command]
async fn write_extensions_manifest(app: tauri::AppHandle, json: String) -> Result<String, String> {
    let path = get_mindforge_home(&app)
        .join("extensions")
        .join("extensions.json");
    tauri::async_runtime::spawn_blocking(move || {
        atomic_write_bytes(&path, json.as_bytes())?;
        Ok(path.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("Extensions manifest write failed: {}", e))?
}

#[tauri::command]
async fn remove_extension_dir(app: tauri::AppHandle, extension_id: String) -> Result<(), String> {
    let path = get_mindforge_home(&app)
        .join("extensions")
        .join(safe_storage_segment(&extension_id));
    tauri::async_runtime::spawn_blocking(move || {
        if path.is_dir() {
            fs::remove_dir_all(&path)
                .map_err(|e| format!("Failed removing extension dir {:?}: {}", path, e))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Extension remove failed: {}", e))?
}

#[tauri::command]
async fn read_user_init_lua(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = get_mindforge_home(&app).join("init.lua");
    tauri::async_runtime::spawn_blocking(move || match fs::read_to_string(&path) {
        Ok(raw) => Ok(Some(raw)),
        Err(_) => Ok(None),
    })
    .await
    .map_err(|e| format!("init.lua read failed: {}", e))?
}

#[tauri::command]
async fn write_user_init_lua(app: tauri::AppHandle, content: String) -> Result<String, String> {
    let path = get_mindforge_home(&app).join("init.lua");
    tauri::async_runtime::spawn_blocking(move || {
        atomic_write_bytes(&path, content.as_bytes())?;
        Ok(path.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("init.lua write failed: {}", e))?
}

/// Reads all `.lua` files under `~/.mindforge/lua/` and `~/.mindforge/nvim/lua/`
/// so modular `require("plugins.terminal")` calls in `init.lua` work across every workspace.
#[tauri::command]
async fn read_user_lua_modules(app: tauri::AppHandle) -> Result<Vec<NativeFsEntry>, String> {
    let mf_home = get_mindforge_home(&app);
    tauri::async_runtime::spawn_blocking(move || {
        let mut out: Vec<NativeFsEntry> = Vec::new();
        for sub in ["lua", "nvim/lua", "plugins"] {
            let dir = mf_home.join(sub);
            if !dir.is_dir() {
                continue;
            }
            let mut stack = vec![dir];
            while let Some(cur) = stack.pop() {
                let Ok(rd) = fs::read_dir(&cur) else { continue };
                for entry_res in rd {
                    let Ok(entry) = entry_res else { continue };
                    let p = entry.path();
                    let Ok(meta) = entry.metadata() else { continue };
                    if meta.is_dir() {
                        stack.push(p);
                    } else if meta.is_file() && meta.len() <= 256 * 1024 {
                        let name = entry.file_name().to_string_lossy().to_string();
                        if !name.to_ascii_lowercase().ends_with(".lua") {
                            continue;
                        }
                        if let Ok(raw) = fs::read_to_string(&p) {
                            let rel = p
                                .strip_prefix(&mf_home)
                                .unwrap_or(&p)
                                .to_string_lossy()
                                .replace('\\', "/");
                            out.push(NativeFsEntry {
                                path: format!(".mindforge/{}", rel),
                                name,
                                is_dir: false,
                                content: Some(raw.replace("\r\n", "\n").replace('\r', "\n")),
                            });
                        }
                    }
                }
            }
        }
        Ok(out)
    })
    .await
    .map_err(|e| format!("User lua modules read failed: {}", e))?
}

#[tauri::command]
async fn write_app_config(app: tauri::AppHandle, json: String) -> Result<String, String> {
    let path = get_mindforge_app_config_path(&app);
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Failed creating appData dir: {}", e))?;
        }
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, json.as_bytes()).map_err(|e| format!("Failed writing app_config temp: {}", e))?;
        if fs::rename(&tmp, &path).is_err() {
            // Windows fallback if destination exists and rename fails
            fs::write(&path, json.as_bytes()).map_err(|e| format!("Failed writing app_config: {}", e))?;
            let _ = fs::remove_file(&tmp);
        }
        Ok(path.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("Config write task failed: {}", e))?
}

#[tauri::command]
async fn download_update_installer(
    app: tauri::AppHandle,
    url: String,
    filename: String,
    total_bytes: Option<u64>,
) -> Result<String, String> {
    let updates_dir = app
        .path()
        .home_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join(".mindforge")
        .join("updates");
    let safe_name: String = filename
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') { c } else { '_' })
        .collect();
    let target_name = if safe_name.is_empty() {
        String::from("MF-IDE-update-installer.exe")
    } else {
        safe_name
    };
    let dest = updates_dir.join(&target_name);
    let dest_clone = dest.clone();
    let app_handle = app.clone();

    tauri::async_runtime::spawn_blocking(move || {
        fs::create_dir_all(&updates_dir)
            .map_err(|e| format!("Failed creating updates dir: {}", e))?;
        let _ = fs::remove_file(&dest_clone);
        let _ = app_handle.emit("update:progress", 0u8);

        #[cfg(target_os = "windows")]
        let curl_bin = "curl.exe";
        #[cfg(not(target_os = "windows"))]
        let curl_bin = "curl";

        let mut cmd = Command::new(curl_bin);
        cmd.args([
            "-fSL",
            "--retry",
            "2",
            "--connect-timeout",
            "15",
            "-o",
            &dest_clone.to_string_lossy(),
            &url,
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start download: {}", e))?;

        let expected = total_bytes.unwrap_or(0);
        let mut last_pct: u8 = 0;

        let status = loop {
            match child.try_wait() {
                Ok(Some(st)) => break st,
                Ok(None) => {
                    if expected > 0 {
                        if let Ok(meta) = fs::metadata(&dest_clone) {
                            let pct = ((meta.len().saturating_mul(100)) / expected).min(99) as u8;
                            if pct != last_pct {
                                last_pct = pct;
                                let _ = app_handle.emit("update:progress", pct);
                            }
                        }
                    }
                    std::thread::sleep(std::time::Duration::from_millis(120));
                }
                Err(e) => return Err(format!("Download wait failed: {}", e)),
            }
        };

        if !status.success() {
            let _ = fs::remove_file(&dest_clone);
            return Err(format!("Download failed with exit code {:?}", status.code()));
        }
        let meta = fs::metadata(&dest_clone)
            .map_err(|e| format!("Downloaded file missing: {}", e))?;
        if meta.len() < 1024 {
            let _ = fs::remove_file(&dest_clone);
            return Err(String::from("Downloaded installer was empty or invalid"));
        }
        let _ = app_handle.emit("update:progress", 100u8);
        Ok(dest_clone.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("Download task failed: {}", e))?
}

#[tauri::command]
fn launch_update_installer(app: tauri::AppHandle, installer_path: String) -> Result<(), String> {
    let p = Path::new(&installer_path);
    if !p.exists() {
        return Err(format!("Installer not found at {}", installer_path));
    }
    #[cfg(target_os = "windows")]
    {
        let is_msi = installer_path.to_ascii_lowercase().ends_with(".msi");
        let mut cmd = if is_msi {
            let mut c = Command::new("msiexec.exe");
            c.args(["/i", &installer_path]);
            c
        } else {
            Command::new(&installer_path)
        };
        cmd.stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed to launch installer: {}", e))?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&installer_path)
            .spawn()
            .map_err(|e| format!("Failed to open installer: {}", e))?;
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&installer_path)
            .spawn()
            .map_err(|e| format!("Failed to open installer: {}", e))?;
    }
    app.exit(0);
    Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMasonStatus {
    pub id: String,
    pub installed: bool,
    pub source: String,
    pub binary_path: Option<String>,
    pub install_dir: String,
}

pub(crate) fn find_on_path(bin_name: &str) -> Option<String> {
    #[cfg(target_os = "windows")]
    let output = hidden_command("where").arg(bin_name).output().ok()?;
    #[cfg(not(target_os = "windows"))]
    let output = Command::new("which").arg(bin_name).output().ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    text.lines().next().map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn append_mason_log(lsp_root: &Path, line: &str) {
    let _ = fs::create_dir_all(lsp_root);
    let log_path = lsp_root.join("mason.log");
    let mut existing = fs::read_to_string(&log_path).unwrap_or_default();
    if existing.len() > 64 * 1024 {
        let keep_from = existing.len() - 32 * 1024;
        existing = existing[keep_from..].to_string();
    }
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    existing.push_str(&format!("[{}] {}\n", secs, line));
    let _ = fs::write(&log_path, existing);
}

pub(crate) fn canonical_mason_id(raw: &str) -> String {
    let clean = raw.trim().to_lowercase();
    match clean.as_str() {
        "html-lsp" | "css-lsp" | "json-lsp" | "eslint-lsp" | "html" | "css" | "cssls" | "json" | "jsonls" => {
            String::from("vscode-langservers-extracted")
        }
        "ts_ls" | "tsserver" | "ts" | "typescript" | "javascript" => {
            String::from("typescript-language-server")
        }
        "emmet-ls" | "emmet" => String::from("emmet-language-server"),
        "liveserver" | "live-server" => String::from("live-server"),
        "prettierd" => String::from("prettier"),
        "lua_ls" | "lua" => String::from("lua-language-server"),
        "rust_analyzer" | "rust" => String::from("rust-analyzer"),
        "py" | "python" => String::from("pyright"),
        _ => clean
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '@' | '/') { c } else { '-' })
            .collect(),
    }
}

pub(crate) fn dir_safe_name(id: &str) -> String {
    id.replace('/', "__").replace('@', "")
}

fn resolve_mason_status(lsp_root: &Path, id: &str) -> NativeMasonStatus {
    let canon = canonical_mason_id(id);
    let dir = lsp_root.join(dir_safe_name(&canon));
    let bin_dir = dir.join("node_modules").join(".bin");
    if bin_dir.is_dir() {
        if let Ok(mut entries) = fs::read_dir(&bin_dir) {
            if let Some(Ok(first)) = entries.next() {
                return NativeMasonStatus {
                    id: canon,
                    installed: true,
                    source: String::from("mason"),
                    binary_path: Some(first.path().to_string_lossy().to_string()),
                    install_dir: dir.to_string_lossy().to_string(),
                };
            }
        }
    }

    let sys_name = match canon.as_str() {
        "pyright" => "pyright-langserver",
        "ruff" => "ruff",
        "typescript-language-server" => "typescript-language-server",
        "vscode-langservers-extracted" => "vscode-html-language-server",
        "lua-language-server" => "lua-language-server",
        "rust-analyzer" => "rust-analyzer",
        "prettier" => "prettier",
        "emmet-language-server" => "emmet-language-server",
        other => other,
    };
    if let Some(sys_bin) = find_on_path(sys_name) {
        return NativeMasonStatus {
            id: canon,
            installed: true,
            source: String::from("system"),
            binary_path: Some(sys_bin),
            install_dir: dir.to_string_lossy().to_string(),
        };
    }

    NativeMasonStatus {
        id: canon,
        installed: false,
        source: String::from("none"),
        binary_path: None,
        install_dir: dir.to_string_lossy().to_string(),
    }
}

#[tauri::command]
fn mason_list_installed(app: tauri::AppHandle) -> Result<Vec<NativeMasonStatus>, String> {
    let lsp_root = app
        .path()
        .home_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join(".mindforge")
        .join("lsp");
    let mut ids: Vec<String> = vec![
        "pyright",
        "ruff",
        "typescript-language-server",
        "vscode-langservers-extracted",
        "emmet-language-server",
        "prettier",
        "lua-language-server",
        "rust-analyzer",
    ]
    .into_iter()
    .map(String::from)
    .collect();

    // Dynamically discover any extra user-installed Mason packages in ~/.mindforge/lsp/*
    if let Ok(entries) = fs::read_dir(&lsp_root) {
        for entry in entries.flatten() {
            if entry.path().is_dir() {
                let name = entry.file_name().to_string_lossy().to_string();
                if !ids.contains(&name) {
                    ids.push(name);
                }
            }
        }
    }
    Ok(ids.iter().map(|id| resolve_mason_status(&lsp_root, id)).collect())
}

#[tauri::command]
async fn mason_install_server(app: tauri::AppHandle, server_id: String) -> Result<NativeMasonStatus, String> {
    let lsp_root = app
        .path()
        .home_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join(".mindforge")
        .join("lsp");
    let id = canonical_mason_id(&server_id);

    tauri::async_runtime::spawn_blocking(move || {
        append_mason_log(&lsp_root, &format!("INFO  [MasonInstall] Installing '{}'...", id));
        let dir = lsp_root.join(dir_safe_name(&id));
        match id.as_str() {
            "ruff" => {
                #[cfg(target_os = "windows")]
                let py = "python";
                #[cfg(not(target_os = "windows"))]
                let py = "python3";
                let out = hidden_command(py)
                    .args(["-m", "pip", "install", "--upgrade", "ruff"])
                    .output()
                    .map_err(|e| format!("pip install ruff failed: {}", e))?;
                if !out.status.success() {
                    let err_txt = String::from_utf8_lossy(&out.stderr);
                    append_mason_log(&lsp_root, &format!("ERROR [MasonInstall] ruff: {}", err_txt.trim()));
                    return Err(format!("pip install ruff failed: {}", err_txt.trim()));
                }
            }
            "rust-analyzer" => {
                if find_on_path("rust-analyzer").is_none() {
                    let out = hidden_command("rustup")
                        .args(["component", "add", "rust-analyzer"])
                        .output()
                        .map_err(|e| format!("rustup failed: {}", e))?;
                    if !out.status.success() {
                        append_mason_log(&lsp_root, "ERROR [MasonInstall] rust-analyzer requires rustup");
                        return Err(String::from("Install rust-analyzer via `rustup component add rust-analyzer`"));
                    }
                }
            }
            "lua-language-server" => {
                if find_on_path("lua-language-server").is_none() {
                    append_mason_log(&lsp_root, "WARN  [MasonInstall] lua-language-server not found on PATH");
                    return Err(String::from("Install lua-language-server via winget/scoop/brew and reopen MF IDE"));
                }
            }
            _ => {
                // Data-driven dynamic npm installer: works for pyright, ts_ls, html-lsp/css-lsp,
                // emmet-language-server, prettier, tailwindcss, yaml-language-server, bash-language-server, etc.!
                fs::create_dir_all(&dir).map_err(|e| format!("Failed creating LSP dir: {}", e))?;
                let pkg = dir.join("package.json");
                if !pkg.exists() {
                    fs::write(&pkg, "{\"name\":\"mf-lsp\",\"private\":true}\n")
                        .map_err(|e| format!("Failed writing package.json: {}", e))?;
                }
                let pkgs: Vec<String> = match id.as_str() {
                    "typescript-language-server" => vec![
                        String::from("typescript-language-server"),
                        String::from("typescript"),
                    ],
                    "emmet-language-server" => vec![String::from("@olrtg/emmet-language-server")],
                    "tailwindcss-language-server" => vec![String::from("@tailwindcss/language-server")],
                    other => vec![other.to_string()],
                };
                let run_npm = |extra_args: &[String]| -> Result<std::process::Output, String> {
                    #[cfg(target_os = "windows")]
                    let mut cmd = {
                        let mut c = hidden_command("cmd");
                        c.args(["/C", "npm", "install", "--no-audit", "--no-fund", "--ignore-scripts"]);
                        c.args(extra_args);
                        c.args(&pkgs);
                        c
                    };
                    #[cfg(not(target_os = "windows"))]
                    let mut cmd = {
                        let mut c = Command::new("npm");
                        c.args(["install", "--no-audit", "--no-fund", "--ignore-scripts"]);
                        c.args(extra_args);
                        c.args(&pkgs);
                        c
                    };
                    // Strip npm 12+ allow-scripts env vars leaked by parent npm/shell processes
                    for (k, _) in std::env::vars() {
                        let lower = k.to_ascii_lowercase();
                        if lower.contains("allow_scripts") || lower == "npm_config_ignore_scripts" {
                            cmd.env_remove(&k);
                        }
                    }
                    cmd.current_dir(&dir)
                        .output()
                        .map_err(|e| format!("npm install failed (ensure Node.js is installed): {}", e))
                };

                let mut out = run_npm(&[])?;
                if !out.status.success() {
                    let err_txt = String::from_utf8_lossy(&out.stderr);
                    // If user's ~/.npmrc or global npmrc sets allow-scripts, retry with an isolated clean npmrc
                    if err_txt.contains("EALLOWSCRIPTS") {
                        let clean_rc = dir.join(".npmrc-mason");
                        let _ = fs::write(&clean_rc, "ignore-scripts=true\n");
                        let rc_str = clean_rc.to_string_lossy().to_string();
                        out = run_npm(&[
                            String::from("--userconfig"),
                            rc_str.clone(),
                            String::from("--globalconfig"),
                            rc_str,
                        ])?;
                    }
                }
                if !out.status.success() {
                    let err_txt = String::from_utf8_lossy(&out.stderr);
                    append_mason_log(&lsp_root, &format!("ERROR [MasonInstall] {}: {}", id, err_txt.trim()));
                    let summary = err_txt
                        .lines()
                        .map(|l| l.trim())
                        .find(|l| !l.is_empty() && !l.starts_with("npm error A complete log"))
                        .unwrap_or("npm install failed");
                    return Err(format!("{} install failed: {}", id, summary));
                }
            }
        }
        append_mason_log(&lsp_root, &format!("OK    [MasonInstall] '{}' installed successfully.", id));
        Ok(resolve_mason_status(&lsp_root, &id))
    })
    .await
    .map_err(|e| format!("Mason install task failed: {}", e))?
}

#[tauri::command]
fn mason_uninstall_server(app: tauri::AppHandle, server_id: String) -> Result<NativeMasonStatus, String> {
    let lsp_root = app
        .path()
        .home_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join(".mindforge")
        .join("lsp");
    let canon = canonical_mason_id(&server_id);
    let dir = lsp_root.join(dir_safe_name(&canon));
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|e| format!("Failed removing {}: {}", canon, e))?;
    }
    append_mason_log(&lsp_root, &format!("INFO  [MasonUninstall] Removed '{}'.", canon));
    Ok(resolve_mason_status(&lsp_root, &canon))
}

#[tauri::command]
fn mason_read_log(app: tauri::AppHandle) -> Result<String, String> {
    let log_path = app
        .path()
        .home_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join(".mindforge")
        .join("lsp")
        .join("mason.log");
    match fs::read_to_string(&log_path) {
        Ok(content) if !content.trim().is_empty() => Ok(content),
        _ => Ok(format!(
            "# Mason Log ({})\n(No Mason installs logged yet — run :MasonInstall <package>)\n",
            log_path.to_string_lossy()
        )),
    }
}

#[tauri::command]
fn run_checkhealth(app: tauri::AppHandle) -> Result<String, String> {
    let home = app.path().home_dir().unwrap_or_else(|_| PathBuf::from("."));
    let app_cfg = home.join(".mindforge").join("appData").join("app_config.json");
    let lsp_root = home.join(".mindforge").join("lsp");
    let mut lines: Vec<String> = vec![
        String::from("=============================================================================="),
        String::from("MF IDE: :checkhealth"),
        String::from("=============================================================================="),
        String::new(),
        String::from("mindforge: runtime & storage"),
        format!("- OK OS / Arch: {} / {}", std::env::consts::OS, std::env::consts::ARCH),
        format!(
            "- {} AppData config: {}",
            if app_cfg.exists() { "OK" } else { "WARNING" },
            app_cfg.to_string_lossy()
        ),
        String::new(),
        String::from("mason: external toolchains"),
    ];

    for (label, bin) in [
        ("node", "node"),
        ("npm", "npm"),
        ("python", if cfg!(target_os = "windows") { "python" } else { "python3" }),
        ("git", "git"),
        ("cargo", "cargo"),
        ("curl", if cfg!(target_os = "windows") { "curl.exe" } else { "curl" }),
    ] {
        match find_on_path(bin) {
            Some(p) => lines.push(format!("- OK {}: {}", label, p)),
            None => lines.push(format!("- WARNING {}: not found on PATH", label)),
        }
    }

    lines.push(String::new());
    lines.push(format!("mason: installed packages ({})", lsp_root.to_string_lossy()));
    let installed = mason_list_installed(app)?;
    let mut any_installed = false;
    for st in &installed {
        if st.installed {
            any_installed = true;
            lines.push(format!(
                "- OK {} ({}) -> {}",
                st.id,
                st.source,
                st.binary_path.as_deref().unwrap_or(&st.install_dir)
            ));
        }
    }
    if !any_installed {
        lines.push(String::from("- WARNING No Mason packages installed yet. Run :MasonInstall html-lsp css-lsp emmet-language-server prettier"));
    }

    Ok(lines.join("\n") + "\n")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Prevent Windows WebView2 from throttling/freezing background terminal streams,
    // timers, and test runners when the user switches to a browser or another window.
    #[cfg(target_os = "windows")]
    {
        let existing = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").unwrap_or_default();
        let bg_flags = "--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";
        if !existing.contains("--disable-background-timer-throttling") {
            let combined = if existing.trim().is_empty() {
                bg_flags.to_string()
            } else {
                format!("{} {}", existing.trim(), bg_flags)
            };
            std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", combined);
        }
    }

    let app = tauri::Builder::default()
        .manage(pty::PtyState::default())
        .manage(lsp::LspState::default())
        .manage(recorder::RecorderState::default())
        .manage(watcher::WatcherState::default())
        .invoke_handler(tauri::generate_handler![
            get_system_info,
            read_app_config,
            write_app_config,
            read_appdata_file,
            write_appdata_file,
            read_workspace_state,
            write_workspace_state,
            read_extensions_manifest,
            write_extensions_manifest,
            remove_extension_dir,
            read_user_init_lua,
            write_user_init_lua,
            read_user_lua_modules,
            read_file_history,
            write_file_history,
            download_update_installer,
            launch_update_installer,
            mason_list_installed,
            mason_install_server,
            mason_uninstall_server,
            mason_read_log,
            run_checkhealth,
            read_workspace_dir,
            inspect_fs_path,
            read_text_file,
            write_text_file,
            delete_fs_path,
            create_dir_path,
            rename_fs_path,
            pick_folder_dialog,
            reveal_in_explorer,
            detect_python_envs,
            run_python_script,
            run_shell_command,
            run_git_command,
            open_in_browser,
            pty::pty_list_profiles,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_set_paused,
            pty::pty_kill,
            pty::pty_kill_all,
            lsp::lsp_sync_document,
            lsp::lsp_completion,
            lsp::lsp_hover,
            lsp::lsp_definition,
            lsp::lsp_rename,
            lsp::lsp_restart,
            lsp::lsp_list_sessions,
            github_auth::github_device_start,
            github_auth::github_device_poll,
            github_auth::github_try_gh_cli_token,
            github_auth::github_fetch_profile,
            github_auth::github_list_repos,
            watcher::watch_workspace_start,
            watcher::watch_workspace_stop,
            recorder::recorder_is_available,
            recorder::recorder_list_audio_devices,
            recorder::recorder_get_default_save_dir,
            recorder::recorder_open_folder,
            recorder::recorder_start,
            recorder::recorder_pause,
            recorder::recorder_resume,
            recorder::recorder_set_mic_enabled,
            recorder::recorder_stop_and_save
        ])
        .build(tauri::generate_context!())
        .expect("error while building MF IDE Tauri desktop application");

    app.run(|app_handle, event| {
        if matches!(
            event,
            tauri::RunEvent::Exit | tauri::RunEvent::ExitRequested { .. }
        ) {
            if let Some(pty_state) = app_handle.try_state::<pty::PtyState>() {
                pty_state.kill_all();
            }
            if let Some(lsp_state) = app_handle.try_state::<lsp::LspState>() {
                lsp_state.kill_all();
            }
            if let Some(watcher_state) = app_handle.try_state::<watcher::WatcherState>() {
                watcher_state.stop();
            }
            if let Some(recorder_state) = app_handle.try_state::<recorder::RecorderState>() {
                recorder_state.stop_on_exit();
            }
        }
    });
}
