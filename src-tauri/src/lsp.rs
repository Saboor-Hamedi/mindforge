use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LspDiagnostic {
    pub line: u32,
    pub severity: String,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unused: Option<bool>,
    pub message: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LspSyncResult {
    pub ok: bool,
    pub server_id: Option<String>,
    pub diagnostics: Vec<LspDiagnostic>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LspCompletionItem {
    pub label: String,
    pub insert_text: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub documentation: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sort_text: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LspHoverResult {
    pub ok: bool,
    pub contents: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub server_id: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LspDefinitionItem {
    pub file_path: String,
    pub uri: String,
    pub line: u32,
    pub col: u32,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LspDefinitionResult {
    pub ok: bool,
    pub locations: Vec<LspDefinitionItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub server_id: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LspTextEdit {
    pub start_line: u32,
    pub start_col: u32,
    pub end_line: u32,
    pub end_col: u32,
    pub new_text: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LspFileEdit {
    pub file_path: String,
    pub uri: String,
    pub edits: Vec<LspTextEdit>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LspRenameResult {
    pub ok: bool,
    pub files: Vec<LspFileEdit>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LspSessionInfo {
    pub server_id: String,
    pub language: String,
    pub workspace_root: String,
    pub pid: u32,
    pub running: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct LspDiagnosticsEvent {
    server_id: String,
    uri: String,
    file_path: String,
    diagnostics: Vec<LspDiagnostic>,
}

struct LspSession {
    server_id: String,
    language: String,
    workspace_root: String,
    pid: u32,
    child: Mutex<Child>,
    stdin: Mutex<ChildStdin>,
    next_id: AtomicU64,
    pending: Arc<Mutex<HashMap<u64, mpsc::Sender<Value>>>>,
    diagnostics_by_uri: Arc<Mutex<HashMap<String, Vec<LspDiagnostic>>>>,
    open_docs: Mutex<HashMap<String, u32>>,
    initialized: AtomicBool,
    alive: Arc<AtomicBool>,
}

impl LspSession {
    fn is_alive(&self) -> bool {
        self.alive.load(Ordering::Relaxed)
    }

    fn write_frame(&self, payload: &Value) -> Result<(), String> {
        let json_str = serde_json::to_string(payload)
            .map_err(|e| format!("Failed serializing LSP payload: {}", e))?;
        let header = format!("Content-Length: {}\r\n\r\n", json_str.len());
        let mut stdin = self
            .stdin
            .lock()
            .map_err(|_| String::from("LSP stdin lock poisoned"))?;
        stdin
            .write_all(header.as_bytes())
            .map_err(|e| format!("LSP write header failed: {}", e))?;
        stdin
            .write_all(json_str.as_bytes())
            .map_err(|e| format!("LSP write body failed: {}", e))?;
        stdin
            .flush()
            .map_err(|e| format!("LSP flush failed: {}", e))?;
        Ok(())
    }

    fn notify(&self, method: &str, params: Value) -> Result<(), String> {
        self.write_frame(&json!({
            "jsonrpc": "2.0",
            "method": method,
            "params": params
        }))
    }

    fn request(&self, method: &str, params: Value, timeout: Duration) -> Result<Value, String> {
        if !self.is_alive() {
            return Err(format!("LSP server '{}' is not running", self.server_id));
        }
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        {
            let mut pending = self
                .pending
                .lock()
                .map_err(|_| String::from("LSP pending map poisoned"))?;
            pending.insert(id, tx);
        }

        if let Err(err) = self.write_frame(&json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params
        })) {
            if let Ok(mut pending) = self.pending.lock() {
                pending.remove(&id);
            }
            return Err(err);
        }

        match rx.recv_timeout(timeout) {
            Ok(msg) => {
                if let Some(err_obj) = msg.get("error") {
                    let message = err_obj
                        .get("message")
                        .and_then(|v| v.as_str())
                        .unwrap_or("LSP JSON-RPC error");
                    Err(String::from(message))
                } else {
                    Ok(msg.get("result").cloned().unwrap_or(Value::Null))
                }
            }
            Err(_) => {
                if let Ok(mut pending) = self.pending.lock() {
                    pending.remove(&id);
                }
                Err(format!("LSP timeout waiting for {}", method))
            }
        }
    }

    fn initialize(&self, root_uri: &str) -> Result<(), String> {
        if self.initialized.load(Ordering::Acquire) {
            return Ok(());
        }
        let _ = self.request(
            "initialize",
            json!({
                "processId": std::process::id(),
                "rootUri": root_uri,
                "capabilities": {
                    "textDocument": {
                        "publishDiagnostics": {
                            "tagSupport": { "valueSet": [1, 2] }
                        },
                        "hover": {
                            "contentFormat": ["markdown", "plaintext"]
                        },
                        "completion": {
                            "completionItem": {
                                "snippetSupport": false,
                                "documentationFormat": ["markdown", "plaintext"]
                            }
                        },
                        "definition": {
                            "linkSupport": false
                        },
                        "rename": {
                            "prepareSupport": false
                        }
                    },
                    "workspace": {
                        "configuration": true
                    }
                }
            }),
            Duration::from_secs(7),
        )?;
        let _ = self.notify("initialized", json!({}));
        self.initialized.store(true, Ordering::Release);
        Ok(())
    }

    fn sync_document(&self, uri: &str, language_id: &str, text: &str) -> Result<(), String> {
        let mut docs = self
            .open_docs
            .lock()
            .map_err(|_| String::from("LSP open_docs poisoned"))?;
        match docs.get_mut(uri) {
            Some(ver) => {
                *ver += 1;
                let v = *ver;
                drop(docs);
                self.notify(
                    "textDocument/didChange",
                    json!({
                        "textDocument": { "uri": uri, "version": v },
                        "contentChanges": [{ "text": text }]
                    }),
                )
            }
            None => {
                docs.insert(String::from(uri), 1);
                drop(docs);
                self.notify(
                    "textDocument/didOpen",
                    json!({
                        "textDocument": {
                            "uri": uri,
                            "languageId": language_id,
                            "version": 1,
                            "text": text
                        }
                    }),
                )
            }
        }
    }

    fn get_diagnostics(&self, uri: &str) -> Vec<LspDiagnostic> {
        self.diagnostics_by_uri
            .lock()
            .ok()
            .and_then(|m| m.get(uri).cloned())
            .unwrap_or_default()
    }

    fn kill(&self) {
        self.alive.store(false, Ordering::Relaxed);
        let _ = self.notify("shutdown", Value::Null);
        let _ = self.notify("exit", Value::Null);
        if let Ok(mut child) = self.child.lock() {
            let _ = child.kill();
            let _ = child.wait();
        }
        if let Ok(mut pending) = self.pending.lock() {
            pending.clear();
        }
    }
}

#[derive(Default)]
pub struct LspState {
    sessions: Mutex<HashMap<String, Arc<LspSession>>>,
}

impl LspState {
    pub fn kill_all(&self) {
        let drained: Vec<Arc<LspSession>> = match self.sessions.lock() {
            Ok(mut map) => map.drain().map(|(_, s)| s).collect(),
            Err(_) => return,
        };
        for s in drained {
            s.kill();
        }
    }

    fn kill_other_workspaces(&self, active_root: &str) {
        let stale: Vec<Arc<LspSession>> = match self.sessions.lock() {
            Ok(mut map) => {
                let keys: Vec<String> = map
                    .iter()
                    .filter(|(_, s)| s.workspace_root != active_root || !s.is_alive())
                    .map(|(k, _)| k.clone())
                    .collect();
                keys.into_iter().filter_map(|k| map.remove(&k)).collect()
            }
            Err(_) => return,
        };
        for s in stale {
            thread::spawn(move || s.kill());
        }
    }
}

fn pick_server_for_language(language: &str) -> Option<&'static str> {
    match language {
        "python" => Some("pyright"),
        "typescript" | "javascript" | "typescriptreact" | "javascriptreact" => {
            Some("typescript-language-server")
        }
        "html" | "css" | "json" => Some("vscode-langservers-extracted"),
        "lua" => Some("lua-language-server"),
        "rust" => Some("rust-analyzer"),
        _ => None,
    }
}

fn map_lsp_language_id(language: &str) -> &str {
    match language {
        "typescript" => "typescript",
        "javascript" => "javascript",
        "python" => "python",
        "html" => "html",
        "css" => "css",
        "json" => "json",
        "lua" => "lua",
        "rust" => "rust",
        other => other,
    }
}

fn lsp_root_dir(app: &AppHandle) -> PathBuf {
    app.path()
        .home_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join(".mindforge")
        .join("lsp")
}

fn candidate_bin_names(server_id: &str, language: &str) -> Vec<&'static str> {
    match server_id {
        "pyright" => vec!["pyright-langserver"],
        "ruff" => vec!["ruff"],
        "typescript-language-server" => vec!["typescript-language-server"],
        "vscode-langservers-extracted" => match language {
            "css" => vec!["vscode-css-language-server"],
            "json" => vec!["vscode-json-language-server"],
            _ => vec!["vscode-html-language-server"],
        },
        "emmet-language-server" => vec!["emmet-language-server"],
        "lua-language-server" => vec!["lua-language-server"],
        "rust-analyzer" => vec!["rust-analyzer"],
        _ => Vec::new(),
    }
}

fn default_lsp_args(server_id: &str) -> Vec<String> {
    match server_id {
        "ruff" => vec![String::from("server")],
        "lua-language-server" | "rust-analyzer" => Vec::new(),
        _ => vec![String::from("--stdio")],
    }
}

fn resolve_server_binary(
    lsp_root: &Path,
    server_id: &str,
    language: &str,
) -> Option<(String, Vec<String>)> {
    let canon = crate::canonical_mason_id(server_id);
    let bin_dir = lsp_root
        .join(crate::dir_safe_name(&canon))
        .join("node_modules")
        .join(".bin");
    let args = default_lsp_args(&canon);

    let names = candidate_bin_names(&canon, language);
    if bin_dir.is_dir() {
        for base in &names {
            let candidates: Vec<PathBuf> = if cfg!(target_os = "windows") {
                vec![
                    bin_dir.join(format!("{}.cmd", base)),
                    bin_dir.join(format!("{}.exe", base)),
                    bin_dir.join(base),
                ]
            } else {
                vec![bin_dir.join(base)]
            };
            for c in candidates {
                if c.is_file() {
                    return Some((c.to_string_lossy().to_string(), args));
                }
            }
        }
        // Dynamic fallback for any :MasonInstall package
        if let Ok(entries) = fs::read_dir(&bin_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if !p.is_file() {
                    continue;
                }
                let fname = entry.file_name().to_string_lossy().to_string();
                let lower = fname.to_lowercase();
                if cfg!(target_os = "windows") {
                    if lower.ends_with(".cmd") || lower.ends_with(".exe") {
                        return Some((p.to_string_lossy().to_string(), vec![String::from("--stdio")]));
                    }
                } else if !lower.ends_with(".ps1") && !lower.ends_with(".cmd") {
                    return Some((p.to_string_lossy().to_string(), vec![String::from("--stdio")]));
                }
            }
        }
    }

    for base in &names {
        if let Some(sys_bin) = crate::find_on_path(base) {
            return Some((sys_bin, args));
        }
    }

    None
}

fn spawn_lsp_process(cmd_path: &str, args: &[String], cwd: &str) -> Result<Child, String> {
    let lower = cmd_path.to_lowercase();
    let is_cmd_shim = cfg!(target_os = "windows") && (lower.ends_with(".cmd") || lower.ends_with(".bat"));

    let mut command = if is_cmd_shim {
        let mut c = Command::new("cmd.exe");
        c.arg("/C").arg(cmd_path);
        for a in args {
            c.arg(a);
        }
        c
    } else {
        let mut c = Command::new(cmd_path);
        for a in args {
            c.arg(a);
        }
        c
    };

    command
        .current_dir(cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());

    // Strip npm 12+ allow_scripts env vars that can break Windows .cmd shims.
    for (k, _) in std::env::vars() {
        let kl = k.to_lowercase();
        if kl.contains("allow_scripts") || kl == "npm_config_ignore_scripts" {
            command.env_remove(&k);
        }
    }

    #[cfg(target_os = "windows")]
    {
        command.creation_flags(CREATE_NO_WINDOW);
    }

    command
        .spawn()
        .map_err(|e| format!("Failed spawning LSP '{}': {}", cmd_path, e))
}

fn percent_encode_uri_path(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 8);
    for b in raw.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'/' | b':' => {
                out.push(b as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

fn percent_decode(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn path_to_file_uri(path: &str) -> String {
    let norm = path.replace('\\', "/");
    let encoded = percent_encode_uri_path(&norm);
    if encoded.starts_with('/') {
        format!("file://{}", encoded)
    } else {
        format!("file:///{}", encoded)
    }
}

fn file_uri_to_path(uri: &str) -> String {
    let stripped = uri.strip_prefix("file://").unwrap_or(uri);
    let decoded = percent_decode(stripped);
    // Windows drive URI like `/C:/Users/...` -> `C:/Users/...`
    if decoded.len() >= 3
        && decoded.as_bytes()[0] == b'/'
        && decoded.as_bytes()[1].is_ascii_alphabetic()
        && decoded.as_bytes()[2] == b':'
    {
        decoded[1..].to_string()
    } else {
        decoded
    }
}

fn resolve_abs_file(root_dir: &str, file_path: &str) -> String {
    let p = Path::new(file_path);
    if p.is_absolute() {
        p.to_string_lossy().to_string()
    } else {
        Path::new(root_dir).join(p).to_string_lossy().to_string()
    }
}

fn resolve_workspace_root(workspace_root: Option<&str>) -> String {
    workspace_root
        .map(str::trim)
        .filter(|s| !s.is_empty() && Path::new(s).is_dir())
        .map(String::from)
        .or_else(|| std::env::current_dir().ok().map(|p| p.to_string_lossy().to_string()))
        .unwrap_or_else(|| String::from("."))
}

fn diag_source_label(server_id: &str) -> &'static str {
    match server_id {
        "ruff" => "ruff",
        "pyright" => "pyright",
        "typescript-language-server" => "tsserver",
        "vscode-langservers-extracted" => "web-lsp",
        "lua-language-server" => "lua",
        "rust-analyzer" => "rust-analyzer",
        _ => "lsp",
    }
}

fn parse_lsp_diagnostics(server_id: &str, params: &Value) -> Vec<LspDiagnostic> {
    let Some(arr) = params.get("diagnostics").and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    let source = String::from(diag_source_label(server_id));
    arr.iter()
        .take(60)
        .map(|d| {
            let line = d
                .get("range")
                .and_then(|r| r.get("start"))
                .and_then(|s| s.get("line"))
                .and_then(|l| l.as_u64())
                .unwrap_or(0) as u32
                + 1;
            let sev_num = d.get("severity").and_then(|v| v.as_u64()).unwrap_or(3);
            let severity = match sev_num {
                1 => String::from("error"),
                2 => String::from("warning"),
                _ => String::from("info"),
            };
            let code = d.get("code").and_then(|c| {
                if let Some(s) = c.as_str() {
                    Some(String::from(s))
                } else {
                    c.as_u64().map(|n| n.to_string())
                }
            });
            let unused = d
                .get("tags")
                .and_then(|t| t.as_array())
                .map(|tags| tags.iter().any(|x| x.as_u64() == Some(1)))
                .filter(|b| *b);
            let raw_msg = d.get("message").and_then(|m| m.as_str()).unwrap_or("");
            let message = match &code {
                Some(c) if !c.is_empty() => format!("{}: {}", c, raw_msg),
                _ => String::from(raw_msg),
            };
            LspDiagnostic {
                line,
                severity,
                source: source.clone(),
                code,
                unused,
                message,
            }
        })
        .collect()
}

fn get_or_start_session(
    app: &AppHandle,
    state: &LspState,
    language: &str,
    workspace_root: Option<&str>,
) -> Result<Arc<LspSession>, String> {
    let server_id = pick_server_for_language(language)
        .ok_or_else(|| format!("No LSP mapping for language '{}'", language))?;
    let root_dir = resolve_workspace_root(workspace_root);

    // Clean up sessions belonging to previous workspaces when switching roots.
    state.kill_other_workspaces(&root_dir);

    let session_key = format!("{}:{}:{}", server_id, language, root_dir);

    if let Ok(map) = state.sessions.lock() {
        if let Some(existing) = map.get(&session_key) {
            if existing.is_alive() {
                return Ok(Arc::clone(existing));
            }
        }
    }

    let lsp_root = lsp_root_dir(app);
    let (cmd_path, args) = resolve_server_binary(&lsp_root, server_id, language)
        .ok_or_else(|| format!("LSP '{}' not installed", server_id))?;

    let mut child = spawn_lsp_process(&cmd_path, &args, &root_dir)?;
    let pid = child.id();
    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| String::from("LSP child stdin unavailable"))?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| String::from("LSP child stdout unavailable"))?;

    let pending: Arc<Mutex<HashMap<u64, mpsc::Sender<Value>>>> = Arc::new(Mutex::new(HashMap::new()));
    let diagnostics_by_uri: Arc<Mutex<HashMap<String, Vec<LspDiagnostic>>>> =
        Arc::new(Mutex::new(HashMap::new()));
    let alive = Arc::new(AtomicBool::new(true));

    // Dedicated response writer handle is unnecessary for publishDiagnostics; reader ignores server pings.
    let session = Arc::new(LspSession {
        server_id: String::from(server_id),
        language: String::from(language),
        workspace_root: root_dir.clone(),
        pid,
        child: Mutex::new(child),
        stdin: Mutex::new(stdin),
        next_id: AtomicU64::new(1),
        pending: Arc::clone(&pending),
        diagnostics_by_uri: Arc::clone(&diagnostics_by_uri),
        open_docs: Mutex::new(HashMap::new()),
        initialized: AtomicBool::new(false),
        alive: Arc::clone(&alive),
    });

    // Spawn stdout JSON-RPC frame reader thread on background OS thread.
    let reader_app = app.clone();
    let reader_server = String::from(server_id);
    let reader_pending = Arc::clone(&pending);
    let reader_diags = Arc::clone(&diagnostics_by_uri);
    let reader_alive = Arc::clone(&alive);
    let reader_session = Arc::clone(&session);
    thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        let mut header_line = String::new();

        loop {
            let mut content_length: usize = 0;
            let mut got_header = false;
            loop {
                header_line.clear();
                match reader.read_line(&mut header_line) {
                    Ok(0) => {
                        reader_alive.store(false, Ordering::Relaxed);
                        return;
                    }
                    Ok(_) => {
                        let trimmed = header_line.trim();
                        if trimmed.is_empty() {
                            break;
                        }
                        if let Some(rest) = trimmed
                            .strip_prefix("Content-Length:")
                            .or_else(|| trimmed.strip_prefix("content-length:"))
                        {
                            if let Ok(len) = rest.trim().parse::<usize>() {
                                content_length = len;
                                got_header = true;
                            }
                        }
                    }
                    Err(_) => {
                        reader_alive.store(false, Ordering::Relaxed);
                        return;
                    }
                }
            }

            if !got_header || content_length == 0 || content_length > 32 * 1024 * 1024 {
                continue;
            }

            let mut body = vec![0u8; content_length];
            if reader.read_exact(&mut body).is_err() {
                reader_alive.store(false, Ordering::Relaxed);
                return;
            }

            let Ok(msg) = serde_json::from_slice::<Value>(&body) else {
                continue;
            };

            let req_id = msg.get("id").cloned();
            let method = msg.get("method").and_then(|v| v.as_str());

            // Response to our outgoing JSON-RPC request
            if method.is_none() {
                if let Some(id_num) = req_id.as_ref().and_then(|v| v.as_u64()) {
                    let tx = reader_pending.lock().ok().and_then(|mut map| map.remove(&id_num));
                    if let Some(sender) = tx {
                        let _ = sender.send(msg);
                    }
                }
                continue;
            }

            // Server-initiated request (must answer per LSP spec so servers like pyright/html-lsp/tsserver don't stall!)
            if let (Some(id_val), Some(m)) = (req_id, method) {
                let result = match m {
                    "workspace/configuration" => {
                        let count = msg
                            .get("params")
                            .and_then(|p| p.get("items"))
                            .and_then(|items| items.as_array())
                            .map(|a| a.len())
                            .unwrap_or(0);
                        Value::Array(vec![Value::Object(serde_json::Map::new()); count])
                    }
                    "workspace/workspaceFolders" => json!([{
                        "uri": path_to_file_uri(&reader_session.workspace_root),
                        "name": Path::new(&reader_session.workspace_root)
                            .file_name()
                            .map(|n| n.to_string_lossy().to_string())
                            .unwrap_or_else(|| String::from("workspace"))
                    }]),
                    "client/registerCapability" | "client/unregisterCapability" => Value::Null,
                    "window/workDoneProgress/create" => Value::Null,
                    _ => Value::Null,
                };
                let _ = reader_session.write_frame(&json!({
                    "jsonrpc": "2.0",
                    "id": id_val,
                    "result": result
                }));
                continue;
            }

            // Server-initiated notification
            if method == Some("textDocument/publishDiagnostics") {
                if let Some(params) = msg.get("params") {
                    if let Some(uri) = params.get("uri").and_then(|v| v.as_str()) {
                        let diags = parse_lsp_diagnostics(&reader_server, params);
                        if let Ok(mut map) = reader_diags.lock() {
                            map.insert(String::from(uri), diags.clone());
                        }
                        let _ = reader_app.emit(
                            "lsp:diagnostics",
                            LspDiagnosticsEvent {
                                server_id: reader_server.clone(),
                                uri: String::from(uri),
                                file_path: file_uri_to_path(uri),
                                diagnostics: diags,
                            },
                        );
                    }
                }
            }
        }
    });

    let root_uri = path_to_file_uri(&root_dir);
    if let Err(err) = session.initialize(&root_uri) {
        session.kill();
        return Err(err);
    }

    if let Ok(mut map) = state.sessions.lock() {
        map.insert(session_key, Arc::clone(&session));
    }

    Ok(session)
}

fn lsp_kind_name(kind_num: u64) -> &'static str {
    match kind_num {
        2 => "method",
        3 => "function",
        4 => "constructor",
        5 => "field",
        6 => "variable",
        7 => "class",
        8 => "interface",
        9 => "module",
        10 => "property",
        14 => "keyword",
        15 => "snippet",
        21 => "constant",
        _ => "symbol",
    }
}

fn extract_markup_text(val: &Value) -> String {
    if let Some(s) = val.as_str() {
        return s.to_string();
    }
    if let Some(arr) = val.as_array() {
        return arr
            .iter()
            .filter_map(|item| {
                if let Some(s) = item.as_str() {
                    Some(s.to_string())
                } else {
                    item.get("value").and_then(|v| v.as_str()).map(String::from)
                }
            })
            .collect::<Vec<_>>()
            .join("\n\n");
    }
    if let Some(s) = val.get("value").and_then(|v| v.as_str()) {
        return s.to_string();
    }
    String::new()
}

#[tauri::command]
pub async fn lsp_sync_document(
    app: AppHandle,
    language: String,
    file_path: String,
    content: String,
    workspace_root: Option<String>,
) -> Result<LspSyncResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<LspState>();
        let session = match get_or_start_session(&app, &state, &language, workspace_root.as_deref()) {
            Ok(s) => s,
            Err(_) => {
                return LspSyncResult {
                    ok: false,
                    server_id: None,
                    diagnostics: Vec::new(),
                };
            }
        };

        let abs = resolve_abs_file(&session.workspace_root, &file_path);
        let uri = path_to_file_uri(&abs);
        if session
            .sync_document(&uri, map_lsp_language_id(&language), &content)
            .is_err()
        {
            return LspSyncResult {
                ok: false,
                server_id: Some(session.server_id.clone()),
                diagnostics: Vec::new(),
            };
        }

        // Brief grace period so fast servers (ruff/pyright/lua) return diagnostics on the first round-trip.
        thread::sleep(Duration::from_millis(120));
        let diagnostics = session.get_diagnostics(&uri);

        LspSyncResult {
            ok: true,
            server_id: Some(session.server_id.clone()),
            diagnostics,
        }
    })
    .await
    .map_err(|e| format!("LSP sync task failed: {}", e))
}

#[tauri::command]
pub async fn lsp_completion(
    app: AppHandle,
    language: String,
    file_path: String,
    content: String,
    line: u32,
    character: u32,
    workspace_root: Option<String>,
) -> Result<Vec<LspCompletionItem>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<LspState>();
        let Ok(session) = get_or_start_session(&app, &state, &language, workspace_root.as_deref())
        else {
            return Vec::new();
        };

        let abs = resolve_abs_file(&session.workspace_root, &file_path);
        let uri = path_to_file_uri(&abs);
        let _ = session.sync_document(&uri, map_lsp_language_id(&language), &content);

        let Ok(result) = session.request(
            "textDocument/completion",
            json!({
                "textDocument": { "uri": uri },
                "position": { "line": line, "character": character }
            }),
            Duration::from_millis(1800),
        ) else {
            return Vec::new();
        };

        let items_val = if let Some(arr) = result.as_array() {
            arr.as_slice()
        } else if let Some(arr) = result.get("items").and_then(|v| v.as_array()) {
            arr.as_slice()
        } else {
            &[]
        };

        items_val
            .iter()
            .take(50)
            .filter_map(|item| {
                let label = item.get("label")?.as_str()?.to_string();
                let insert_text = item
                    .get("insertText")
                    .and_then(|v| v.as_str())
                    .map(String::from)
                    .unwrap_or_else(|| label.clone());
                let kind_num = item.get("kind").and_then(|v| v.as_u64()).unwrap_or(0);
                let detail = item
                    .get("detail")
                    .and_then(|v| v.as_str())
                    .map(String::from);
                let documentation = item.get("documentation").map(extract_markup_text).filter(|s| !s.is_empty());
                let sort_text = item
                    .get("sortText")
                    .and_then(|v| v.as_str())
                    .map(String::from);
                Some(LspCompletionItem {
                    label,
                    insert_text,
                    kind: String::from(lsp_kind_name(kind_num)),
                    detail,
                    documentation,
                    sort_text,
                })
            })
            .collect()
    })
    .await
    .map_err(|e| format!("LSP completion task failed: {}", e))
}

#[tauri::command]
pub async fn lsp_hover(
    app: AppHandle,
    language: String,
    file_path: String,
    content: String,
    line: u32,
    character: u32,
    workspace_root: Option<String>,
) -> Result<LspHoverResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<LspState>();
        let Ok(session) = get_or_start_session(&app, &state, &language, workspace_root.as_deref())
        else {
            return LspHoverResult {
                ok: false,
                contents: String::new(),
                server_id: None,
            };
        };

        let abs = resolve_abs_file(&session.workspace_root, &file_path);
        let uri = path_to_file_uri(&abs);
        let _ = session.sync_document(&uri, map_lsp_language_id(&language), &content);

        let Ok(result) = session.request(
            "textDocument/hover",
            json!({
                "textDocument": { "uri": uri },
                "position": { "line": line, "character": character }
            }),
            Duration::from_millis(2000),
        ) else {
            return LspHoverResult {
                ok: false,
                contents: String::new(),
                server_id: Some(session.server_id.clone()),
            };
        };

        let contents = result
            .get("contents")
            .map(extract_markup_text)
            .unwrap_or_default()
            .trim()
            .to_string();

        LspHoverResult {
            ok: !contents.is_empty(),
            contents,
            server_id: Some(session.server_id.clone()),
        }
    })
    .await
    .map_err(|e| format!("LSP hover task failed: {}", e))
}

#[tauri::command]
pub async fn lsp_definition(
    app: AppHandle,
    language: String,
    file_path: String,
    content: String,
    line: u32,
    character: u32,
    workspace_root: Option<String>,
) -> Result<LspDefinitionResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<LspState>();
        let Ok(session) = get_or_start_session(&app, &state, &language, workspace_root.as_deref())
        else {
            return LspDefinitionResult {
                ok: false,
                locations: Vec::new(),
                server_id: None,
            };
        };

        let abs = resolve_abs_file(&session.workspace_root, &file_path);
        let uri = path_to_file_uri(&abs);
        let _ = session.sync_document(&uri, map_lsp_language_id(&language), &content);

        let Ok(result) = session.request(
            "textDocument/definition",
            json!({
                "textDocument": { "uri": uri },
                "position": { "line": line, "character": character }
            }),
            Duration::from_millis(2500),
        ) else {
            return LspDefinitionResult {
                ok: false,
                locations: Vec::new(),
                server_id: Some(session.server_id.clone()),
            };
        };

        let mut locations: Vec<LspDefinitionItem> = Vec::new();
        let raw_list: Vec<&Value> = if let Some(arr) = result.as_array() {
            arr.iter().collect()
        } else if result.is_object() {
            vec![&result]
        } else {
            Vec::new()
        };

        for item in raw_list {
            let loc_uri = item
                .get("uri")
                .or_else(|| item.get("targetUri"))
                .and_then(|v| v.as_str());
            let range = item
                .get("range")
                .or_else(|| item.get("targetSelectionRange"))
                .or_else(|| item.get("targetRange"));
            let (Some(u), Some(r)) = (loc_uri, range) else {
                continue;
            };
            let ln = r
                .get("start")
                .and_then(|s| s.get("line"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as u32
                + 1;
            let col = r
                .get("start")
                .and_then(|s| s.get("character"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as u32
                + 1;
            locations.push(LspDefinitionItem {
                file_path: file_uri_to_path(u),
                uri: String::from(u),
                line: ln,
                col,
            });
        }

        LspDefinitionResult {
            ok: !locations.is_empty(),
            locations,
            server_id: Some(session.server_id.clone()),
        }
    })
    .await
    .map_err(|e| format!("LSP definition task failed: {}", e))
}

#[tauri::command]
pub async fn lsp_rename(
    app: AppHandle,
    language: String,
    file_path: String,
    content: String,
    line: u32,
    character: u32,
    new_name: String,
    workspace_root: Option<String>,
) -> Result<LspRenameResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<LspState>();
        let session = match get_or_start_session(&app, &state, &language, workspace_root.as_deref())
        {
            Ok(s) => s,
            Err(err) => {
                return LspRenameResult {
                    ok: false,
                    files: Vec::new(),
                    error: Some(err),
                };
            }
        };

        let abs = resolve_abs_file(&session.workspace_root, &file_path);
        let uri = path_to_file_uri(&abs);
        let _ = session.sync_document(&uri, map_lsp_language_id(&language), &content);

        let result = match session.request(
            "textDocument/rename",
            json!({
                "textDocument": { "uri": uri },
                "position": { "line": line, "character": character },
                "newName": new_name
            }),
            Duration::from_millis(3500),
        ) {
            Ok(v) => v,
            Err(err) => {
                return LspRenameResult {
                    ok: false,
                    files: Vec::new(),
                    error: Some(err),
                };
            }
        };

        let mut files: Vec<LspFileEdit> = Vec::new();
        let parse_edits = |arr: &[Value]| -> Vec<LspTextEdit> {
            arr.iter()
                .filter_map(|e| {
                    let r = e.get("range")?;
                    let s = r.get("start")?;
                    let en = r.get("end")?;
                    Some(LspTextEdit {
                        start_line: s.get("line")?.as_u64()? as u32,
                        start_col: s.get("character")?.as_u64()? as u32,
                        end_line: en.get("line")?.as_u64()? as u32,
                        end_col: en.get("character")?.as_u64()? as u32,
                        new_text: String::from(e.get("newText")?.as_str()?),
                    })
                })
                .collect()
        };

        if let Some(changes) = result.get("changes").and_then(|v| v.as_object()) {
            for (u, val) in changes {
                if let Some(arr) = val.as_array() {
                    files.push(LspFileEdit {
                        file_path: file_uri_to_path(u),
                        uri: u.clone(),
                        edits: parse_edits(arr),
                    });
                }
            }
        } else if let Some(doc_changes) = result.get("documentChanges").and_then(|v| v.as_array()) {
            for dc in doc_changes {
                let Some(u) = dc
                    .get("textDocument")
                    .and_then(|td| td.get("uri"))
                    .and_then(|v| v.as_str())
                else {
                    continue;
                };
                if let Some(arr) = dc.get("edits").and_then(|v| v.as_array()) {
                    files.push(LspFileEdit {
                        file_path: file_uri_to_path(u),
                        uri: String::from(u),
                        edits: parse_edits(arr),
                    });
                }
            }
        }

        LspRenameResult {
            ok: !files.is_empty(),
            files,
            error: None,
        }
    })
    .await
    .map_err(|e| format!("LSP rename task failed: {}", e))
}

#[tauri::command]
pub fn lsp_restart(state: State<'_, LspState>, server_id: Option<String>) -> Result<u32, String> {
    let target = server_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(crate::canonical_mason_id);

    let killed: Vec<Arc<LspSession>> = {
        let mut map = state
            .sessions
            .lock()
            .map_err(|_| String::from("LSP state lock poisoned"))?;
        let keys: Vec<String> = map
            .iter()
            .filter(|(_, s)| match &target {
                Some(t) => s.server_id == *t,
                None => true,
            })
            .map(|(k, _)| k.clone())
            .collect();
        keys.into_iter().filter_map(|k| map.remove(&k)).collect()
    };

    let count = killed.len() as u32;
    for s in killed {
        thread::spawn(move || s.kill());
    }
    Ok(count)
}

#[tauri::command]
pub fn lsp_list_sessions(state: State<'_, LspState>) -> Result<Vec<LspSessionInfo>, String> {
    let map = state
        .sessions
        .lock()
        .map_err(|_| String::from("LSP state lock poisoned"))?;
    Ok(map
        .values()
        .map(|s| LspSessionInfo {
            server_id: s.server_id.clone(),
            language: s.language.clone(),
            workspace_root: s.workspace_root.clone(),
            pid: s.pid,
            running: s.is_alive(),
        })
        .collect())
}
