use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::Manager;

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

fn should_skip_dir(name: &str) -> bool {
    matches!(
        name,
        "node_modules" | ".git" | "target" | "dist" | ".next" | "__pycache__" | ".venv"
    )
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
    let read_dir = fs::read_dir(current).map_err(|e| format!("Failed reading {:?}: {}", current, e))?;
    for entry_res in read_dir {
        if out.len() >= max_files {
            break;
        }
        let entry = entry_res.map_err(|e| e.to_string())?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let meta = entry.metadata().map_err(|e| e.to_string())?;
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
            collect_entries_recursive(root, &path, out, max_files)?;
        } else if meta.is_file() && meta.len() <= 512 * 1024 {
            let content = fs::read_to_string(&path).ok();
            if content.is_some() {
                out.push(NativeFsEntry {
                    path: rel,
                    name,
                    is_dir: false,
                    content,
                });
            }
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
fn read_workspace_dir(root_path: String) -> Result<Vec<NativeFsEntry>, String> {
    let root = PathBuf::from(&root_path);
    if !root.exists() || !root.is_dir() {
        return Err(format!("Directory does not exist: {}", root_path));
    }
    let mut entries = Vec::new();
    collect_entries_recursive(&root, &root, &mut entries, 500)?;
    Ok(entries)
}

#[tauri::command]
fn read_text_file(file_path: String) -> Result<String, String> {
    fs::read_to_string(&file_path).map_err(|e| format!("Unable to read {}: {}", file_path, e))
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
fn run_shell_command(command: String, cwd: Option<String>) -> Result<ShellExecResult, String> {
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = Command::new("cmd");
        c.args(["/C", &command]);
        c
    };

    #[cfg(not(target_os = "windows"))]
    let mut cmd = {
        let mut c = Command::new("sh");
        c.args(["-lc", &command]);
        c
    };

    if let Some(dir) = cwd {
        if !dir.trim().is_empty() {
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
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_system_info,
            read_workspace_dir,
            read_text_file,
            write_text_file,
            delete_fs_path,
            run_shell_command
        ])
        .run(tauri::generate_context!())
        .expect("error while running MF IDE Tauri desktop application");
}
