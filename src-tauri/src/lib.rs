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
            let content = fs::read_to_string(&path)
                .ok()
                .map(|s| s.replace("\r\n", "\n").replace('\r', "\n"));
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

fn python_exe_in_env(dir: &Path) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let candidates = [dir.join("python.exe"), dir.join("Scripts").join("python.exe")];
    #[cfg(not(target_os = "windows"))]
    let candidates = [dir.join("bin").join("python3"), dir.join("bin").join("python")];
    candidates.into_iter().find(|p| p.exists())
}

fn probe_python_version(exe: &Path) -> Option<String> {
    let out = Command::new(exe).arg("--version").output().ok()?;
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

        let mut cmd = Command::new(&exe);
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
                let mut c = Command::new(bash);
                c.args(["-lc", &command]);
                c
            } else {
                let mut c = Command::new("cmd");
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

fn get_mindforge_app_config_path(app: &tauri::AppHandle) -> PathBuf {
    if let Ok(home) = app.path().home_dir() {
        return home.join(".mindforge").join("appData").join("app_config.json");
    }
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from(".mindforge"))
        .join("app_config.json")
}

#[tauri::command]
fn read_app_config(app: tauri::AppHandle) -> Result<String, String> {
    let path = get_mindforge_app_config_path(&app);
    match fs::read_to_string(&path) {
        Ok(raw) => Ok(raw),
        Err(_) => Ok(String::from("{}")),
    }
}

#[tauri::command]
fn write_app_config(app: tauri::AppHandle, json: String) -> Result<String, String> {
    let path = get_mindforge_app_config_path(&app);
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
}

#[tauri::command]
async fn download_update_installer(
    app: tauri::AppHandle,
    url: String,
    filename: String,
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

    tauri::async_runtime::spawn_blocking(move || {
        fs::create_dir_all(&updates_dir)
            .map_err(|e| format!("Failed creating updates dir: {}", e))?;
        #[cfg(target_os = "windows")]
        let curl_bin = "curl.exe";
        #[cfg(not(target_os = "windows"))]
        let curl_bin = "curl";

        let status = Command::new(curl_bin)
            .args([
                "-fSL",
                "--retry",
                "2",
                "--connect-timeout",
                "15",
                "-o",
                &dest_clone.to_string_lossy(),
                &url,
            ])
            .status()
            .map_err(|e| format!("Failed to start download: {}", e))?;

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
        Command::new("cmd")
            .args(["/C", "start", "", &installer_path])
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

fn find_on_path(bin_name: &str) -> Option<String> {
    #[cfg(target_os = "windows")]
    let output = Command::new("where").arg(bin_name).output().ok()?;
    #[cfg(not(target_os = "windows"))]
    let output = Command::new("which").arg(bin_name).output().ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    text.lines().next().map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn resolve_mason_status(lsp_root: &Path, id: &str) -> NativeMasonStatus {
    let dir = lsp_root.join(id);
    let bin_dir = dir.join("node_modules").join(".bin");
    let expected_bin = match id {
        "pyright" => Some(if cfg!(target_os = "windows") { "pyright-langserver.cmd" } else { "pyright-langserver" }),
        "typescript-language-server" => Some(if cfg!(target_os = "windows") { "typescript-language-server.cmd" } else { "typescript-language-server" }),
        "vscode-langservers-extracted" => Some(if cfg!(target_os = "windows") { "vscode-html-language-server.cmd" } else { "vscode-html-language-server" }),
        _ => None,
    };

    if let Some(bin) = expected_bin {
        let local_bin = bin_dir.join(bin);
        if local_bin.exists() {
            return NativeMasonStatus {
                id: id.to_string(),
                installed: true,
                source: String::from("mason"),
                binary_path: Some(local_bin.to_string_lossy().to_string()),
                install_dir: dir.to_string_lossy().to_string(),
            };
        }
    }

    let sys_name = match id {
        "pyright" => "pyright-langserver",
        "ruff" => "ruff",
        "typescript-language-server" => "typescript-language-server",
        "vscode-langservers-extracted" => "vscode-html-language-server",
        "lua-language-server" => "lua-language-server",
        "rust-analyzer" => "rust-analyzer",
        _ => id,
    };
    if let Some(sys_bin) = find_on_path(sys_name) {
        return NativeMasonStatus {
            id: id.to_string(),
            installed: true,
            source: String::from("system"),
            binary_path: Some(sys_bin),
            install_dir: dir.to_string_lossy().to_string(),
        };
    }

    NativeMasonStatus {
        id: id.to_string(),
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
    let ids = [
        "pyright",
        "ruff",
        "typescript-language-server",
        "vscode-langservers-extracted",
        "lua-language-server",
        "rust-analyzer",
    ];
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
    let id = server_id.clone();

    tauri::async_runtime::spawn_blocking(move || {
        let dir = lsp_root.join(&id);
        match id.as_str() {
            "pyright" | "typescript-language-server" | "vscode-langservers-extracted" => {
                fs::create_dir_all(&dir).map_err(|e| format!("Failed creating LSP dir: {}", e))?;
                let pkg = dir.join("package.json");
                if !pkg.exists() {
                    fs::write(&pkg, "{\"name\":\"mf-lsp\",\"private\":true}\n")
                        .map_err(|e| format!("Failed writing package.json: {}", e))?;
                }
                let pkgs: Vec<&str> = match id.as_str() {
                    "pyright" => vec!["pyright"],
                    "typescript-language-server" => vec!["typescript-language-server", "typescript"],
                    _ => vec!["vscode-langservers-extracted"],
                };
                #[cfg(target_os = "windows")]
                let mut cmd = {
                    let mut c = Command::new("cmd");
                    c.args(["/C", "npm", "install", "--no-audit", "--no-fund"]);
                    c.args(&pkgs);
                    c
                };
                #[cfg(not(target_os = "windows"))]
                let mut cmd = {
                    let mut c = Command::new("npm");
                    c.args(["install", "--no-audit", "--no-fund"]);
                    c.args(&pkgs);
                    c
                };
                let out = cmd
                    .current_dir(&dir)
                    .output()
                    .map_err(|e| format!("npm install failed (ensure Node.js is installed): {}", e))?;
                if !out.status.success() {
                    let err_txt = String::from_utf8_lossy(&out.stderr);
                    return Err(format!("npm install failed: {}", err_txt.trim()));
                }
            }
            "ruff" => {
                #[cfg(target_os = "windows")]
                let py = "python";
                #[cfg(not(target_os = "windows"))]
                let py = "python3";
                let out = Command::new(py)
                    .args(["-m", "pip", "install", "--upgrade", "ruff"])
                    .output()
                    .map_err(|e| format!("pip install ruff failed: {}", e))?;
                if !out.status.success() {
                    let err_txt = String::from_utf8_lossy(&out.stderr);
                    return Err(format!("pip install ruff failed: {}", err_txt.trim()));
                }
            }
            "rust-analyzer" => {
                if find_on_path("rust-analyzer").is_none() {
                    let out = Command::new("rustup")
                        .args(["component", "add", "rust-analyzer"])
                        .output()
                        .map_err(|e| format!("rustup failed: {}", e))?;
                    if !out.status.success() {
                        return Err(String::from("Install rust-analyzer via `rustup component add rust-analyzer`"));
                    }
                }
            }
            "lua-language-server" => {
                if find_on_path("lua-language-server").is_none() {
                    return Err(String::from("Install lua-language-server via winget/scoop/brew and reopen MF IDE"));
                }
            }
            _ => return Err(format!("Unknown LSP server: {}", id)),
        }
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
    let dir = lsp_root.join(&server_id);
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|e| format!("Failed removing {}: {}", server_id, e))?;
    }
    Ok(resolve_mason_status(&lsp_root, &server_id))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_system_info,
            read_app_config,
            write_app_config,
            download_update_installer,
            launch_update_installer,
            mason_list_installed,
            mason_install_server,
            mason_uninstall_server,
            read_workspace_dir,
            read_text_file,
            write_text_file,
            delete_fs_path,
            create_dir_path,
            rename_fs_path,
            pick_folder_dialog,
            detect_python_envs,
            run_python_script,
            run_shell_command
        ])
        .run(tauri::generate_context!())
        .expect("error while running MF IDE Tauri desktop application");
}
