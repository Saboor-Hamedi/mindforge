use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use tauri::{AppHandle, Emitter, State};

static NEXT_PTY_ID: AtomicU64 = AtomicU64::new(1);

struct PtySession {
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Mutex<Box<dyn Write + Send>>,
    child: Mutex<Box<dyn portable_pty::Child + Send + Sync>>,
}

impl PtySession {
    fn kill(&self) {
        if let Ok(mut child) = self.child.lock() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[derive(Default)]
pub struct PtyState {
    sessions: Arc<Mutex<HashMap<String, Arc<PtySession>>>>,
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
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PtySpawnResult {
    pub session_id: String,
    pub shell_label: String,
    pub shell_path: String,
    pub cwd: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct PtyExitPayload {
    exit_code: Option<u32>,
}

fn find_git_bash_windows() -> Option<String> {
    // Prefer `usr\bin\bash.exe` (the real MSYS2 bash binary) over `bin\bash.exe`
    // (a launcher shim that spawns a child process and can stall under Windows ConPTY).
    let candidates = [
        r"C:\Program Files\Git\usr\bin\bash.exe",
        r"C:\Program Files (x86)\Git\usr\bin\bash.exe",
        r"C:\Program Files\Git\bin\bash.exe",
        r"C:\Program Files (x86)\Git\bin\bash.exe",
    ];
    for c in candidates {
        if Path::new(c).exists() {
            return Some(String::from(c));
        }
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        for sub in [
            Path::new(&local).join("Programs").join("Git").join("usr").join("bin").join("bash.exe"),
            Path::new(&local).join("Programs").join("Git").join("bin").join("bash.exe"),
        ] {
            if sub.exists() {
                return Some(sub.to_string_lossy().to_string());
            }
        }
    }
    None
}

fn resolve_default_shell(requested: Option<&str>) -> (String, Vec<String>, String) {
    if let Some(req) = requested {
        let trimmed = req.trim();
        let lower = trimmed.to_lowercase();
        if !trimmed.is_empty() {
            if cfg!(target_os = "windows") {
                if lower == "bash" || lower == "git-bash" || lower == "gitbash" {
                    if let Some(gb) = find_git_bash_windows() {
                        return (gb, vec![String::from("-l"), String::from("-i")], String::from("git-bash"));
                    }
                } else if lower == "pwsh" || lower == "powershell" || lower == "ps" {
                    if let Some(pwsh) = crate::find_on_path("pwsh.exe").or_else(|| crate::find_on_path("pwsh")) {
                        return (pwsh, vec![String::from("-NoLogo")], String::from("pwsh"));
                    }
                    let ps = crate::find_on_path("powershell.exe")
                        .unwrap_or_else(|| String::from("powershell.exe"));
                    return (ps, vec![String::from("-NoLogo")], String::from("powershell"));
                } else if lower == "cmd" || lower == "cmd.exe" {
                    return (String::from("cmd.exe"), Vec::new(), String::from("cmd"));
                } else if Path::new(trimmed).exists() {
                    let label = Path::new(trimmed)
                        .file_stem()
                        .map(|s| s.to_string_lossy().to_string())
                        .unwrap_or_else(|| String::from("shell"));
                    return (String::from(trimmed), Vec::new(), label);
                }
            } else if Path::new(trimmed).exists() {
                let label = Path::new(trimmed)
                    .file_name()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_else(|| String::from("sh"));
                return (
                    String::from(trimmed),
                    vec![String::from("-l")],
                    label,
                );
            } else if let Some(found) = crate::find_on_path(trimmed) {
                return (found, vec![String::from("-l")], String::from(trimmed));
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(pwsh) = crate::find_on_path("pwsh.exe").or_else(|| crate::find_on_path("pwsh")) {
            return (pwsh, vec![String::from("-NoLogo")], String::from("pwsh"));
        }
        if let Some(ps) = crate::find_on_path("powershell.exe") {
            return (ps, vec![String::from("-NoLogo")], String::from("powershell"));
        }
        if let Some(gb) = find_git_bash_windows() {
            return (gb, vec![String::from("-l"), String::from("-i")], String::from("git-bash"));
        }
        (String::from("cmd.exe"), Vec::new(), String::from("cmd"))
    }

    #[cfg(not(target_os = "windows"))]
    {
        let shell = std::env::var("SHELL")
            .ok()
            .filter(|s| !s.trim().is_empty() && Path::new(s).exists())
            .or_else(|| {
                if Path::new("/bin/zsh").exists() {
                    Some(String::from("/bin/zsh"))
                } else if Path::new("/bin/bash").exists() {
                    Some(String::from("/bin/bash"))
                } else {
                    Some(String::from("/bin/sh"))
                }
            })
            .unwrap_or_else(|| String::from("/bin/sh"));
        let label = Path::new(&shell)
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| String::from("sh"));
        let args = if label == "sh" {
            Vec::new()
        } else {
            vec![String::from("-l")]
        };
        (shell, args, label)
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
                // Invalid byte sequence — emit valid prefix + replacement char and advance.
                let mut out = String::from_utf8_lossy(&buf[..valid_up_to]).into_owned();
                out.push('\u{FFFD}');
                buf.drain(..valid_up_to + err_len);
                out
            } else {
                // Incomplete multi-byte sequence at the end of the chunk — wait for next read.
                let out = String::from_utf8_lossy(&buf[..valid_up_to]).into_owned();
                buf.drain(..valid_up_to);
                out
            }
        }
    }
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
) -> Result<PtySpawnResult, String> {
    let sessions_arc = Arc::clone(&state.sessions);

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

        let (shell_path, shell_args, shell_label) = resolve_default_shell(shell.as_deref());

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
            // Keep Git Bash in `resolved_cwd` instead of `cd $HOME` during `/etc/profile` login init.
            cmd.env("CHERE_INVOKING", "1");
            cmd.env("MSYSTEM", "MINGW64");
        }

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| format!("Failed to spawn shell '{}': {}", shell_path, e))?;

        // Drop slave immediately so reader sees EOF when the shell exits.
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

        let session = Arc::new(PtySession {
            master: Mutex::new(pair.master),
            writer: Mutex::new(writer),
            child: Mutex::new(child),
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

        thread::Builder::new()
            .name(format!("mf-pty-{}", seq))
            .spawn(move || {
                let mut raw = [0u8; 8192];
                let mut pending_utf8: Vec<u8> = Vec::with_capacity(16);

                loop {
                    match reader.read(&mut raw) {
                        Ok(0) => break,
                        Ok(n) => {
                            pending_utf8.extend_from_slice(&raw[..n]);
                            let text = drain_valid_utf8(&mut pending_utf8);
                            if !text.is_empty() {
                                let _ = app.emit(&data_event, text);
                            }
                        }
                        Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
                        Err(_) => break,
                    }
                }

                if !pending_utf8.is_empty() {
                    let tail = String::from_utf8_lossy(&pending_utf8).into_owned();
                    if !tail.is_empty() {
                        let _ = app.emit(&data_event, tail);
                    }
                }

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
            cwd: resolved_cwd,
        })
    })
    .await
    .map_err(|e| format!("PTY spawn task failed: {}", e))?
}

#[tauri::command]
pub fn pty_write(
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

    let mut writer = session
        .writer
        .lock()
        .map_err(|_| String::from("PTY writer lock poisoned"))?;
    writer
        .write_all(data.as_bytes())
        .map_err(|e| format!("PTY write failed: {}", e))?;
    let _ = writer.flush();
    Ok(())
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
