use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

static NEXT_PTY_ID: AtomicU64 = AtomicU64::new(1);

struct PtySession {
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Mutex<Box<dyn Write + Send>>,
    child: Mutex<Box<dyn portable_pty::Child + Send + Sync>>,
    pid: Option<u32>,
    paused: Arc<AtomicBool>,
}

/// Terminates the full child process tree (prevents orphaned dev servers / locked ports).
fn kill_process_tree(pid: u32) {
    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("taskkill.exe");
        cmd.args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(CREATE_NO_WINDOW);
        let _ = cmd.output();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = Command::new("pkill")
            .args(["-TERM", "-P", &pid.to_string()])
            .output();
        let _ = Command::new("kill")
            .args(["-TERM", &format!("-{}", pid)])
            .output();
    }
}

impl PtySession {
    fn kill(&self) {
        self.paused.store(false, Ordering::Relaxed);
        if let Some(pid) = self.pid {
            kill_process_tree(pid);
        }
        if let Ok(mut child) = self.child.lock() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ShellProfileInfo {
    pub id: String,
    pub name: String,
    pub path: String,
    pub args: Vec<String>,
    pub icon: String,
    pub is_default: bool,
}

#[derive(Default)]
pub struct PtyState {
    sessions: Arc<Mutex<HashMap<String, Arc<PtySession>>>>,
    profiles_cache: Mutex<Option<Vec<ShellProfileInfo>>>,
}

impl PtyState {
    pub fn kill_all(&self) {
        let drained: Vec<Arc<PtySession>> = {
            match self.sessions.lock() {
                Ok(mut map) => map.drain().map(|(_, s)| s).collect(),
                Err(_) => return,
            }
        };
        for session in drained {
            session.kill();
        }
    }

    fn get_or_detect_profiles(&self, force_refresh: bool) -> Vec<ShellProfileInfo> {
        if !force_refresh {
            if let Ok(guard) = self.profiles_cache.lock() {
                if let Some(ref cached) = *guard {
                    return cached.clone();
                }
            }
        }
        let detected = detect_shell_profiles();
        if let Ok(mut guard) = self.profiles_cache.lock() {
            *guard = Some(detected.clone());
        }
        detected
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PtySpawnResult {
    pub session_id: String,
    pub shell_label: String,
    pub shell_path: String,
    pub profile_id: String,
    pub cwd: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct PtyExitPayload {
    exit_code: Option<u32>,
}

/// Pure-Rust sub-millisecond executable lookup on `PATH` (never spawns `where.exe` or `which`).
fn find_exe_fast(bin_name: &str) -> Option<String> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        let candidate = dir.join(bin_name);
        if candidate.is_file() {
            return Some(candidate.to_string_lossy().to_string());
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn find_first_existing(paths: &[PathBuf]) -> Option<String> {
    for p in paths {
        if p.is_file() {
            return Some(p.to_string_lossy().to_string());
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn find_git_bash_windows() -> Option<String> {
    // Prefer `usr\bin\bash.exe` (real MSYS2 bash) over `bin\bash.exe` (shim that can stall under ConPTY).
    let mut candidates: Vec<PathBuf> = vec![
        PathBuf::from(r"C:\Program Files\Git\usr\bin\bash.exe"),
        PathBuf::from(r"C:\Program Files (x86)\Git\usr\bin\bash.exe"),
        PathBuf::from(r"C:\Program Files\Git\bin\bash.exe"),
        PathBuf::from(r"C:\Program Files (x86)\Git\bin\bash.exe"),
    ];
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let base = Path::new(&local).join("Programs").join("Git");
        candidates.push(base.join("usr").join("bin").join("bash.exe"));
        candidates.push(base.join("bin").join("bash.exe"));
    }
    if let Ok(pf) = std::env::var("ProgramFiles") {
        let base = Path::new(&pf).join("Git");
        candidates.push(base.join("usr").join("bin").join("bash.exe"));
        candidates.push(base.join("bin").join("bash.exe"));
    }
    find_first_existing(&candidates)
}

#[cfg(target_os = "windows")]
fn detect_shell_profiles() -> Vec<ShellProfileInfo> {
    let mut profiles: Vec<ShellProfileInfo> = Vec::new();
    let mut seen_ids: HashSet<String> = HashSet::new();

    let mut push = |id: &str, name: &str, path: String, args: Vec<&str>, icon: &str| {
        if seen_ids.insert(id.to_string()) {
            profiles.push(ShellProfileInfo {
                id: id.to_string(),
                name: name.to_string(),
                path,
                args: args.into_iter().map(String::from).collect(),
                icon: icon.to_string(),
                is_default: false,
            });
        }
    };

    // 1. PowerShell 7+ (pwsh)
    let mut pwsh_candidates = vec![
        PathBuf::from(r"C:\Program Files\PowerShell\7\pwsh.exe"),
        PathBuf::from(r"C:\Program Files\PowerShell\7-preview\pwsh.exe"),
    ];
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        pwsh_candidates.push(
            Path::new(&local)
                .join("Microsoft")
                .join("WindowsApps")
                .join("pwsh.exe"),
        );
    }
    if let Some(pwsh) = find_exe_fast("pwsh.exe").or_else(|| find_first_existing(&pwsh_candidates)) {
        push("pwsh", "PowerShell 7", pwsh, vec!["-NoLogo", "-NoProfile"], "powershell");
    }

    // 2. Windows PowerShell 5.1 (skip slow/OneDrive profile.ps1 for instant startup)
    let sys_root = std::env::var("SystemRoot").unwrap_or_else(|_| String::from(r"C:\Windows"));
    let win_ps_default = Path::new(&sys_root)
        .join("System32")
        .join("WindowsPowerShell")
        .join("v1.0")
        .join("powershell.exe");
    if let Some(ps) = find_first_existing(&[win_ps_default]).or_else(|| find_exe_fast("powershell.exe")) {
        push("powershell", "Windows PowerShell", ps, vec!["-NoLogo", "-NoProfile"], "powershell");
    }

    // 3. Git Bash
    if let Some(gb) = find_git_bash_windows() {
        push("git-bash", "Git Bash", gb, vec!["-l", "-i"], "bash");
    }

    // 4. Command Prompt
    let comspec = std::env::var("ComSpec")
        .ok()
        .filter(|s| Path::new(s).is_file())
        .unwrap_or_else(|| {
            Path::new(&sys_root)
                .join("System32")
                .join("cmd.exe")
                .to_string_lossy()
                .to_string()
        });
    if Path::new(&comspec).is_file() {
        push("cmd", "Command Prompt", comspec, vec![], "cmd");
    }

    // 5. WSL (if installed)
    let wsl_path = Path::new(&sys_root).join("System32").join("wsl.exe");
    if wsl_path.is_file() {
        push("wsl", "WSL", wsl_path.to_string_lossy().to_string(), vec![], "wsl");
    }

    // 6. Optional shells: Zsh (MSYS2 / Git), Fish, Nushell
    let zsh_candidates = [
        PathBuf::from(r"C:\msys64\usr\bin\zsh.exe"),
        PathBuf::from(r"C:\Program Files\Git\usr\bin\zsh.exe"),
    ];
    if let Some(zsh) = find_exe_fast("zsh.exe").or_else(|| find_first_existing(&zsh_candidates)) {
        push("zsh", "Zsh", zsh, vec!["-l", "-i"], "zsh");
    }

    let fish_candidates = [PathBuf::from(r"C:\msys64\usr\bin\fish.exe")];
    if let Some(fish) = find_exe_fast("fish.exe").or_else(|| find_first_existing(&fish_candidates)) {
        push("fish", "Fish", fish, vec!["-l"], "fish");
    }

    if let Some(nu) = find_exe_fast("nu.exe") {
        push("nu", "Nushell", nu, vec![], "shell");
    }

    if let Some(first) = profiles.first_mut() {
        first.is_default = true;
    }
    profiles
}

#[cfg(not(target_os = "windows"))]
fn detect_shell_profiles() -> Vec<ShellProfileInfo> {
    let mut profiles: Vec<ShellProfileInfo> = Vec::new();
    let mut seen_ids: HashSet<String> = HashSet::new();

    let mut push = |id: &str, name: &str, path: String, args: Vec<&str>, icon: &str, is_default: bool| {
        if seen_ids.insert(id.to_string()) {
            profiles.push(ShellProfileInfo {
                id: id.to_string(),
                name: name.to_string(),
                path,
                args: args.into_iter().map(String::from).collect(),
                icon: icon.to_string(),
                is_default,
            });
        }
    };

    let env_shell = std::env::var("SHELL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty() && Path::new(s).is_file());

    let catalog: &[(&str, &str, &[&str], &[&str], &str)] = &[
        ("zsh", "Zsh", &["/bin/zsh", "/usr/bin/zsh", "/opt/homebrew/bin/zsh", "/usr/local/bin/zsh"], &["-l"], "zsh"),
        ("bash", "Bash", &["/bin/bash", "/usr/bin/bash", "/opt/homebrew/bin/bash", "/usr/local/bin/bash"], &["-l"], "bash"),
        ("fish", "Fish", &["/opt/homebrew/bin/fish", "/usr/local/bin/fish", "/usr/bin/fish", "/bin/fish"], &["-l"], "fish"),
        ("pwsh", "PowerShell", &["/usr/local/bin/pwsh", "/opt/homebrew/bin/pwsh", "/usr/bin/pwsh"], &["-NoLogo"], "powershell"),
        ("nu", "Nushell", &["/opt/homebrew/bin/nu", "/usr/local/bin/nu", "/usr/bin/nu"], &[], "shell"),
        ("sh", "sh", &["/bin/sh", "/usr/bin/sh"], &[], "shell"),
    ];

    // Put user's login $SHELL first if it exists
    if let Some(ref sh_path) = env_shell {
        let bin = Path::new(sh_path)
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| String::from("sh"));
        if let Some((id, name, _, args, icon)) = catalog.iter().find(|(id, ..)| *id == bin) {
            push(id, name, sh_path.clone(), args.to_vec(), icon, true);
        } else {
            let args = if bin == "sh" { vec![] } else { vec!["-l"] };
            push(&bin, &bin, sh_path.clone(), args, "shell", true);
        }
    }

    for (id, name, paths, args, icon) in catalog {
        if seen_ids.contains(*id) {
            continue;
        }
        let found = paths
            .iter()
            .find(|p| Path::new(p).is_file())
            .map(|p| p.to_string())
            .or_else(|| find_exe_fast(id));
        if let Some(found_path) = found {
            push(id, name, found_path, args.to_vec(), icon, false);
        }
    }

    if !profiles.iter().any(|p| p.is_default) {
        if let Some(first) = profiles.first_mut() {
            first.is_default = true;
        }
    }
    profiles
}

fn apply_clean_profile_args(profile_id: &str, base_args: Vec<String>, clean_profile: bool) -> Vec<String> {
    if !clean_profile {
        return base_args;
    }
    match profile_id {
        "pwsh" | "powershell" => vec![String::from("-NoLogo"), String::from("-NoProfile")],
        "git-bash" | "bash" => vec![String::from("--noprofile"), String::from("--norc"), String::from("-i")],
        "zsh" => vec![String::from("-f")],
        _ => base_args,
    }
}

fn resolve_shell_from_profiles(
    profiles: &[ShellProfileInfo],
    requested: Option<&str>,
    clean_profile: bool,
) -> (String, Vec<String>, String, String) {
    if let Some(req) = requested {
        let trimmed = req.trim();
        let lower = trimmed.to_lowercase();
        if !trimmed.is_empty() && lower != "default" && lower != "auto" {
            // Exact ID or common alias match against detected profiles
            let alias = match lower.as_str() {
                "ps" | "powershell.exe" => "powershell",
                "pwsh.exe" => "pwsh",
                "gitbash" => "git-bash",
                "cmd.exe" => "cmd",
                "wsl.exe" => "wsl",
                other => other,
            };

            if let Some(p) = profiles.iter().find(|p| p.id == alias || p.name.to_lowercase() == lower) {
                let args = apply_clean_profile_args(&p.id, p.args.clone(), clean_profile);
                return (p.path.clone(), args, p.id.clone(), p.id.clone());
            }

            // On Windows, "bash" maps to "git-bash" if present
            if alias == "bash" {
                if let Some(p) = profiles.iter().find(|p| p.id == "git-bash") {
                    let args = apply_clean_profile_args(&p.id, p.args.clone(), clean_profile);
                    return (p.path.clone(), args, p.id.clone(), p.id.clone());
                }
            }

            // Direct executable path
            if Path::new(trimmed).is_file() {
                let label = Path::new(trimmed)
                    .file_stem()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_else(|| String::from("shell"));
                let args = apply_clean_profile_args(&label, Vec::new(), clean_profile);
                return (String::from(trimmed), args, label.clone(), label);
            }

            if let Some(found) = find_exe_fast(trimmed) {
                let args = apply_clean_profile_args(&lower, Vec::new(), clean_profile);
                return (found, args, lower.clone(), lower);
            }
        }
    }

    if let Some(default_prof) = profiles.iter().find(|p| p.is_default).or_else(|| profiles.first()) {
        let args = apply_clean_profile_args(&default_prof.id, default_prof.args.clone(), clean_profile);
        return (
            default_prof.path.clone(),
            args,
            default_prof.id.clone(),
            default_prof.id.clone(),
        );
    }

    #[cfg(target_os = "windows")]
    {
        (
            String::from("cmd.exe"),
            Vec::new(),
            String::from("cmd"),
            String::from("cmd"),
        )
    }
    #[cfg(not(target_os = "windows"))]
    {
        (
            String::from("/bin/sh"),
            Vec::new(),
            String::from("sh"),
            String::from("sh"),
        )
    }
}

/// Extract valid UTF-8 prefix from `buf`, keeping any incomplete trailing UTF-8 sequence in `buf`.
fn drain_valid_utf8(buf: &mut Vec<u8>) -> String {
    if buf.is_empty() {
        return String::new();
    }
    match std::str::from_utf8(buf) {
        Ok(s) => {
            let out = s.to_string();
            buf.clear();
            out
        }
        Err(err) => {
            let valid_up_to = err.valid_up_to();
            if let Some(err_len) = err.error_len() {
                let mut out = String::from_utf8_lossy(&buf[..valid_up_to]).into_owned();
                out.push('\u{FFFD}');
                buf.drain(..valid_up_to + err_len);
                out
            } else {
                let out = String::from_utf8_lossy(&buf[..valid_up_to]).into_owned();
                buf.drain(..valid_up_to);
                out
            }
        }
    }
}

#[tauri::command]
pub fn pty_list_profiles(
    state: State<'_, PtyState>,
    refresh: Option<bool>,
) -> Result<Vec<ShellProfileInfo>, String> {
    Ok(state.get_or_detect_profiles(refresh.unwrap_or(false)))
}

#[tauri::command]
pub async fn pty_spawn(
    app: AppHandle,
    state: State<'_, PtyState>,
    session_id: Option<String>,
    cwd: Option<String>,
    shell: Option<String>,
    cols: Option<u16>,
    rows: Option<u16>,
    clean_profile: Option<bool>,
) -> Result<PtySpawnResult, String> {
    let sessions_arc = Arc::clone(&state.sessions);
    let profiles = state.get_or_detect_profiles(false);

    tauri::async_runtime::spawn_blocking(move || {
        let init_cols = cols.unwrap_or(100).max(2);
        let init_rows = rows.unwrap_or(28).max(2);

        let resolved_cwd = cwd
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty() && Path::new(s).is_dir())
            .map(String::from)
            .or_else(|| {
                std::env::var("HOME")
                    .or_else(|_| std::env::var("USERPROFILE"))
                    .ok()
                    .filter(|s| Path::new(s).is_dir())
            })
            .or_else(|| std::env::current_dir().ok().map(|p| p.to_string_lossy().to_string()))
            .unwrap_or_else(|| String::from("."));

        let (shell_path, shell_args, shell_label, profile_id) =
            resolve_shell_from_profiles(&profiles, shell.as_deref(), clean_profile.unwrap_or(false));

        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: init_rows,
                cols: init_cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("Failed to open PTY: {}", e))?;

        let mut cmd = CommandBuilder::new(&shell_path);
        for arg in &shell_args {
            cmd.arg(arg);
        }
        cmd.cwd(&resolved_cwd);
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        cmd.env("TERM_PROGRAM", "MindForgeIDE");
        if shell_label == "git-bash" {
            cmd.env("CHERE_INVOKING", "1");
            cmd.env("MSYSTEM", "MINGW64");
        }

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| format!("Failed to spawn shell '{}': {}", shell_path, e))?;

        let child_pid = child.process_id();
        drop(pair.slave);

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| format!("Failed to clone PTY reader: {}", e))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| format!("Failed to take PTY writer: {}", e))?;

        let seq = NEXT_PTY_ID.fetch_add(1, Ordering::Relaxed);
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let final_session_id = session_id
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("pty_{}_{}", ts, seq));

        let paused = Arc::new(AtomicBool::new(false));
        let session = Arc::new(PtySession {
            master: Mutex::new(pair.master),
            writer: Mutex::new(writer),
            child: Mutex::new(child),
            pid: child_pid,
            paused: Arc::clone(&paused),
        });

        {
            let mut map = sessions_arc
                .lock()
                .map_err(|_| String::from("PTY session state poisoned"))?;
            map.insert(final_session_id.clone(), Arc::clone(&session));
        }

        let sessions_ref = Arc::clone(&sessions_arc);
        let thread_session_id = final_session_id.clone();
        let thread_session = Arc::clone(&session);
        let data_event = format!("pty:data:{}", final_session_id);
        let exit_event = format!("pty:exit:{}", final_session_id);

        // Adaptive low-latency / high-throughput channel:
        // Reader thread drains OS PTY at full speed (32KB chunks) without ever stalling on IPC.
        // Emitter thread flushes single interactive chunks immediately (<1ms) and coalesces
        // rapid bursts (e.g. test runners / builds) into up to 64KB / 6ms IPC frames.
        let (tx, rx) = mpsc::sync_channel::<Vec<u8>>(128);

        let app_for_emit = app.clone();
        let paused_for_emit = Arc::clone(&paused);
        thread::Builder::new()
            .name(format!("mf-pty-emit-{}", seq))
            .spawn(move || {
                const MAX_BATCH_BYTES: usize = 65_536;
                const COALESCE_WINDOW: Duration = Duration::from_millis(6);
                let mut pending_utf8: Vec<u8> = Vec::with_capacity(8192);

                while let Ok(first) = rx.recv() {
                    // Honor frontend write-queue backpressure (watermarks) during extreme log floods
                    while paused_for_emit.load(Ordering::Relaxed) {
                        thread::sleep(Duration::from_millis(12));
                    }
                    pending_utf8.extend_from_slice(&first);

                    // If more chunks are already queued (burst mode), coalesce briefly to avoid IPC flooding.
                    if pending_utf8.len() < MAX_BATCH_BYTES {
                        let deadline = Instant::now() + COALESCE_WINDOW;
                        while pending_utf8.len() < MAX_BATCH_BYTES {
                            match rx.try_recv() {
                                Ok(next) => pending_utf8.extend_from_slice(&next),
                                Err(mpsc::TryRecvError::Empty) => {
                                    // If we already have a tiny interactive chunk (e.g. single keystroke echo),
                                    // flush right away with zero artificial delay!
                                    if pending_utf8.len() <= 512 {
                                        break;
                                    }
                                    let now = Instant::now();
                                    if now >= deadline {
                                        break;
                                    }
                                    match rx.recv_timeout(deadline - now) {
                                        Ok(next) => pending_utf8.extend_from_slice(&next),
                                        Err(_) => break,
                                    }
                                }
                                Err(mpsc::TryRecvError::Disconnected) => break,
                            }
                        }
                    }

                    let text = drain_valid_utf8(&mut pending_utf8);
                    if !text.is_empty() {
                        let _ = app_for_emit.emit(&data_event, text);
                    }
                }

                if !pending_utf8.is_empty() {
                    let tail = String::from_utf8_lossy(&pending_utf8).into_owned();
                    if !tail.is_empty() {
                        let _ = app_for_emit.emit(&data_event, tail);
                    }
                }
            })
            .map_err(|e| format!("Failed to spawn PTY emitter thread: {}", e))?;

        thread::Builder::new()
            .name(format!("mf-pty-read-{}", seq))
            .spawn(move || {
                let mut raw = [0u8; 32_768];
                loop {
                    match reader.read(&mut raw) {
                        Ok(0) => break,
                        Ok(n) => {
                            if tx.send(raw[..n].to_vec()).is_err() {
                                break;
                            }
                        }
                        Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
                        Err(_) => break,
                    }
                }
                drop(tx);

                let exit_code = thread_session
                    .child
                    .lock()
                    .ok()
                    .and_then(|mut c| c.wait().ok())
                    .map(|status| status.exit_code());

                if let Ok(mut map) = sessions_ref.lock() {
                    map.remove(&thread_session_id);
                }

                let _ = app.emit(&exit_event, PtyExitPayload { exit_code });
            })
            .map_err(|e| format!("Failed to spawn PTY reader thread: {}", e))?;

        Ok(PtySpawnResult {
            session_id: final_session_id,
            shell_label,
            shell_path,
            profile_id,
            cwd: resolved_cwd,
        })
    })
    .await
    .map_err(|e| format!("PTY spawn task failed: {}", e))?
}

#[tauri::command]
pub async fn pty_write(
    state: State<'_, PtyState>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    let session = {
        let map = state
            .sessions
            .lock()
            .map_err(|_| String::from("PTY session state poisoned"))?;
        map.get(&session_id).cloned()
    }
    .ok_or_else(|| format!("PTY session not found: {}", session_id))?;

    tauri::async_runtime::spawn_blocking(move || {
        let mut writer = session
            .writer
            .lock()
            .map_err(|_| String::from("PTY writer lock poisoned"))?;
        writer
            .write_all(data.as_bytes())
            .map_err(|e| format!("PTY write failed: {}", e))?;
        let _ = writer.flush();
        Ok(())
    })
    .await
    .map_err(|e| format!("PTY write task failed: {}", e))?
}

#[tauri::command]
pub fn pty_resize(
    state: State<'_, PtyState>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let session = {
        let map = state
            .sessions
            .lock()
            .map_err(|_| String::from("PTY session state poisoned"))?;
        map.get(&session_id).cloned()
    };

    let Some(session) = session else {
        return Ok(());
    };

    let master = session
        .master
        .lock()
        .map_err(|_| String::from("PTY master lock poisoned"))?;
    master
        .resize(PtySize {
            rows: rows.max(2),
            cols: cols.max(2),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("PTY resize failed: {}", e))?;
    Ok(())
}

#[tauri::command]
pub fn pty_set_paused(
    state: State<'_, PtyState>,
    session_id: String,
    paused: bool,
) -> Result<(), String> {
    let session = {
        let map = state
            .sessions
            .lock()
            .map_err(|_| String::from("PTY session state poisoned"))?;
        map.get(&session_id).cloned()
    };
    if let Some(s) = session {
        s.paused.store(paused, Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
pub fn pty_kill(state: State<'_, PtyState>, session_id: String) -> Result<(), String> {
    let session = {
        let mut map = state
            .sessions
            .lock()
            .map_err(|_| String::from("PTY session state poisoned"))?;
        map.remove(&session_id)
    };

    if let Some(s) = session {
        thread::spawn(move || {
            s.kill();
        });
    }
    Ok(())
}

#[tauri::command]
pub fn pty_kill_all(state: State<'_, PtyState>) -> Result<usize, String> {
    let drained: Vec<Arc<PtySession>> = {
        let mut map = state
            .sessions
            .lock()
            .map_err(|_| String::from("PTY session state poisoned"))?;
        map.drain().map(|(_, s)| s).collect()
    };
    let count = drained.len();
    if !drained.is_empty() {
        thread::spawn(move || {
            for s in drained {
                s.kill();
            }
        });
    }
    Ok(count)
}
