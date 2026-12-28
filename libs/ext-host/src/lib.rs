use obox_ext_sdk::{ContextSnapshot, OboxHostVTable, OBOX_EXT_ABI_VERSION};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::cell::RefCell;
use std::collections::HashMap;
use std::ffi::{CStr, CString};
use std::fs;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::os::raw::{c_char, c_void};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::time::{Duration, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeHostCall {
    pub method: String,
    pub params_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeExtActionOutcome {
    pub ok: bool,
    pub entry_path: Option<String>,
    pub registered_commands: Vec<String>,
    pub host_calls: Vec<NativeHostCall>,
    pub result_json: Option<String>,
    pub error: Option<String>,
}

impl NativeExtActionOutcome {
    fn fail(msg: impl Into<String>) -> Self {
        Self {
            ok: false,
            entry_path: None,
            registered_commands: Vec::new(),
            host_calls: Vec::new(),
            result_json: None,
            error: Some(msg.into()),
        }
    }
}

struct ActiveCallState {
    snapshot: ContextSnapshot,
    registered_commands: Vec<String>,
    host_calls: Vec<NativeHostCall>,
}

thread_local! {
    static ACTIVE_CALL: RefCell<Option<ActiveCallState>> = const { RefCell::new(None) };
}

pub type PyExecHookFn = fn(&str, &str, &str, Option<&str>) -> Result<String, String>;
pub type PyInfoHookFn = fn(&str, &str) -> Result<String, String>;
pub type PyWebAggHookFn = fn(&str, &str, &str) -> Result<String, String>;

struct PyBridgeConfig {
    embed_dir: String,
    pyd_path: String,
    exec_fn: PyExecHookFn,
    info_fn: PyInfoHookFn,
    webagg_fn: PyWebAggHookFn,
}

static PY_BRIDGE_CONFIG: OnceLock<RwLock<Option<PyBridgeConfig>>> = OnceLock::new();

fn py_bridge_slot() -> &'static RwLock<Option<PyBridgeConfig>> {
    PY_BRIDGE_CONFIG.get_or_init(|| RwLock::new(None))
}

/// Registers the in-process Rust->Python `.pyd` (`obox_py.pyd` / `obox_py.so`) bridge callbacks
/// so native Rust extensions calling `obox.python.*` / `obox.python.matplotlib.*` execute
/// directly through the embedded Python 3.14t `.pyd` engine.
pub fn configure_py_bridge(
    embed_dir: String,
    pyd_path: String,
    exec_fn: PyExecHookFn,
    info_fn: PyInfoHookFn,
    webagg_fn: PyWebAggHookFn,
) {
    if let Ok(mut guard) = py_bridge_slot().write() {
        *guard = Some(PyBridgeConfig {
            embed_dir,
            pyd_path,
            exec_fn,
            info_fn,
            webagg_fn,
        });
    }
}

fn call_py_bridge_webagg(cmd: &Value) -> Value {
    let cfg = match py_bridge_slot().read() {
        Ok(guard) => match guard.as_ref() {
            Some(c) => (c.embed_dir.clone(), c.pyd_path.clone(), c.webagg_fn),
            None => {
                return json!({
                    "ok": false,
                    "error": "Python .pyd bridge is not configured in obox-ext-host (missing obox_py.pyd)."
                });
            }
        },
        Err(_) => {
            return json!({ "ok": false, "error": "Python .pyd bridge lock poisoned." });
        }
    };
    let cmd_json = cmd.to_string();
    match (cfg.2)(&cfg.0, &cfg.1, &cmd_json) {
        Ok(raw) => serde_json::from_str(&raw).unwrap_or_else(|_| {
            json!({
                "ok": false,
                "error": format!("Invalid JSON returned by obox_py.webagg_command: {raw}")
            })
        }),
        Err(err) => json!({ "ok": false, "error": err }),
    }
}

fn call_py_bridge_exec(code: &str, globals_json: Option<&str>) -> Value {
    let cfg = match py_bridge_slot().read() {
        Ok(guard) => match guard.as_ref() {
            Some(c) => (c.embed_dir.clone(), c.pyd_path.clone(), c.exec_fn),
            None => {
                return json!({
                    "ok": false,
                    "error": "Python .pyd bridge is not configured in obox-ext-host (missing obox_py.pyd)."
                });
            }
        },
        Err(_) => {
            return json!({ "ok": false, "error": "Python .pyd bridge lock poisoned." });
        }
    };
    match (cfg.2)(&cfg.0, &cfg.1, code, globals_json) {
        Ok(raw) => serde_json::from_str(&raw).unwrap_or_else(|_| {
            json!({
                "ok": false,
                "error": format!("Invalid JSON returned by obox_py.exec: {raw}")
            })
        }),
        Err(err) => json!({ "ok": false, "error": err }),
    }
}

fn call_py_bridge_runtime_info() -> Value {
    let cfg = match py_bridge_slot().read() {
        Ok(guard) => match guard.as_ref() {
            Some(c) => (c.embed_dir.clone(), c.pyd_path.clone(), c.info_fn),
            None => {
                return json!({
                    "ready": false,
                    "error": "Python .pyd bridge is not configured in obox-ext-host (missing obox_py.pyd)."
                });
            }
        },
        Err(_) => {
            return json!({ "ready": false, "error": "Python .pyd bridge lock poisoned." });
        }
    };
    match (cfg.2)(&cfg.0, &cfg.1) {
        Ok(raw) => {
            let mut val: Value = serde_json::from_str(&raw).unwrap_or_else(|_| {
                json!({
                    "ready": false,
                    "error": format!("Invalid JSON returned by obox_py.runtime_info: {raw}")
                })
            });
            if let Some(obj) = val.as_object_mut() {
                obj.entry("ready").or_insert_with(|| json!(true));
                obj.entry("pythonDir").or_insert_with(|| json!(cfg.0));
                obj.entry("pydPath").or_insert_with(|| json!(cfg.1));
            }
            val
        }
        Err(err) => json!({ "ready": false, "error": err }),
    }
}

/// Calls the loopback-only authenticated Electron main-process bridge (`OBOX_HOST_BRIDGE_URL`)
/// using pure `std::net::TcpStream` (zero extra crates). Guarantees automatic proxy routing
/// and main-process AI API key isolation for all Rust extensions.
fn call_internal_host_bridge(method: &str, path: &str, body: Option<&Value>) -> Value {
    call_internal_host_bridge_with_timeout(method, path, body, 125)
}

fn call_internal_host_bridge_with_timeout(
    method: &str,
    path: &str,
    body: Option<&Value>,
    read_timeout_secs: u64,
) -> Value {
    let Ok(base_url) = std::env::var("OBOX_HOST_BRIDGE_URL") else {
        return json!({
            "ok": false,
            "error": "obox internal host bridge is not available in this runtime."
        });
    };
    let token = std::env::var("OBOX_HOST_BRIDGE_TOKEN").unwrap_or_default();
    let addr = base_url
        .trim()
        .strip_prefix("http://")
        .unwrap_or(base_url.trim())
        .trim_end_matches('/');

    let mut stream = match TcpStream::connect(addr) {
        Ok(s) => s,
        Err(err) => {
            return json!({
                "ok": false,
                "error": format!("Failed to connect to obox host bridge ({addr}): {err}")
            });
        }
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(read_timeout_secs.max(10))));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(30)));

    let payload = body.map(|v| v.to_string()).unwrap_or_default();
    let req_head = format!(
        "{method} {path} HTTP/1.1\r\nHost: {addr}\r\nX-Obox-Bridge-Token: {token}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        payload.len()
    );
    if let Err(err) = stream
        .write_all(req_head.as_bytes())
        .and_then(|_| stream.write_all(payload.as_bytes()))
        .and_then(|_| stream.flush())
    {
        return json!({ "ok": false, "error": format!("Host bridge write failed: {err}") });
    }

    let mut raw = Vec::new();
    if let Err(err) = stream.read_to_end(&mut raw) {
        return json!({ "ok": false, "error": format!("Host bridge read failed: {err}") });
    }
    let text = String::from_utf8_lossy(&raw);
    let body_str = text
        .split_once("\r\n\r\n")
        .map(|(_, b)| b)
        .unwrap_or(text.as_ref())
        .trim();
    serde_json::from_str(body_str).unwrap_or_else(|_| {
        json!({
            "ok": false,
            "error": format!("Invalid JSON response from obox host bridge: {}", &body_str[..body_str.len().min(200)])
        })
    })
}

fn canonicalize_path_with_tail(raw_path: &str, base_dir: Option<&Path>) -> Result<PathBuf, String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err("Target filesystem path cannot be empty".to_string());
    }
    if trimmed.contains('\0') {
        return Err("Target filesystem path contains illegal null byte".to_string());
    }
    let input_path = Path::new(trimmed);
    let joined = if input_path.is_absolute() {
        input_path.to_path_buf()
    } else if let Some(base) = base_dir {
        base.join(input_path)
    } else {
        std::env::current_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join(input_path)
    };

    // Normalize lexical `.` / `..` segments before walking up existing ancestors
    let mut normalized = PathBuf::new();
    for comp in joined.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                normalized.pop();
            }
            other => normalized.push(other.as_os_str()),
        }
    }

    let mut trailing = Vec::new();
    let mut cursor = normalized.as_path();
    loop {
        if let Ok(real) = fs::canonicalize(cursor) {
            let mut out = real;
            for seg in trailing.into_iter().rev() {
                out.push(seg);
            }
            return Ok(out);
        }
        if let Some(name) = cursor.file_name() {
            trailing.push(name.to_os_string());
        }
        match cursor.parent() {
            Some(parent) if parent != cursor => cursor = parent,
            _ => return Ok(normalized),
        }
    }
}

fn is_path_within_root(candidate: &Path, root: &Path, allow_equal_root: bool) -> bool {
    let c_str = candidate.to_string_lossy();
    let r_str = root.to_string_lossy();
    #[cfg(windows)]
    let (c_norm, r_norm) = (c_str.to_lowercase(), r_str.to_lowercase());
    #[cfg(not(windows))]
    let (c_norm, r_norm) = (c_str.into_owned(), r_str.into_owned());

    if c_norm == r_norm {
        return allow_equal_root;
    }
    let sep = std::path::MAIN_SEPARATOR;
    let prefix = if r_norm.ends_with(sep) {
        r_norm
    } else {
        format!("{r_norm}{sep}")
    };
    c_norm.starts_with(&prefix)
}

/// Authorizes `workspace.fs.*` access for a native Rust extension.
/// - In desktop Electron runtime (`OBOX_HOST_BRIDGE_URL`), delegates to Electron main-process
///   `fsGuard` (`POST /fs/authorize`), which allows the extension's own directory & storage
///   automatically and prompts the user interactively on EVERY external path access.
/// - In headless mode without a host bridge, strictly confines access to the extension's own
///   directory & storage directory and rejects external paths.
fn authorize_workspace_fs(
    state: &ActiveCallState,
    operation: &str,
    target: &str,
    recursive: bool,
) -> Result<PathBuf, String> {
    let ext_id = state.snapshot.extension_id.trim();
    if std::env::var("OBOX_HOST_BRIDGE_URL").is_ok() {
        let resp = call_internal_host_bridge_with_timeout(
            "POST",
            "/fs/authorize",
            Some(&json!({
                "extensionId": ext_id,
                "operation": operation,
                "path": target,
                "recursive": recursive
            })),
            300,
        );
        let allowed = resp.get("allowed").and_then(Value::as_bool).unwrap_or(false);
        if allowed {
            let resolved = resp
                .get("resolvedPath")
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(target);
            return Ok(PathBuf::from(resolved));
        }
        let err_msg = resp
            .get("error")
            .and_then(Value::as_str)
            .unwrap_or("Filesystem access outside extension directory was denied");
        return Err(err_msg.to_string());
    }

    // Headless fallback: strictly confine to extension_path & global_storage_path
    let base_dir = if !state.snapshot.extension_path.trim().is_empty() {
        Some(Path::new(state.snapshot.extension_path.trim()))
    } else {
        None
    };
    let canonical_target = canonicalize_path_with_tail(target, base_dir)?;
    let allow_equal_root = operation != "delete";

    let mut allowed_roots = Vec::new();
    if !state.snapshot.extension_path.trim().is_empty() {
        if let Ok(p) = canonicalize_path_with_tail(&state.snapshot.extension_path, None) {
            allowed_roots.push(p);
        }
    }
    if !state.snapshot.global_storage_path.trim().is_empty() {
        if let Ok(p) = canonicalize_path_with_tail(&state.snapshot.global_storage_path, None) {
            allowed_roots.push(p);
        }
    }

    if allowed_roots
        .iter()
        .any(|root| is_path_within_root(&canonical_target, root, allow_equal_root))
    {
        return Ok(canonical_target);
    }

    Err(format!(
        "Access denied: workspace.fs.{operation} outside extension directory requires user authorization ({})",
        canonical_target.display()
    ))
}

fn sanitize_db_filename(raw: &str) -> String {
    let trimmed = raw.trim();
    let cleaned: String = trimmed
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed_dots = cleaned.trim_start_matches('.');
    if trimmed_dots.is_empty() {
        "data.db".to_string()
    } else if trimmed_dots.ends_with(".db") || trimmed_dots.ends_with(".sqlite") {
        trimmed_dots.to_string()
    } else {
        format!("{trimmed_dots}.db")
    }
}

fn resolve_ext_db_path(state: &ActiveCallState, params: &Value) -> Result<PathBuf, String> {
    let base_str = if !state.snapshot.extension_path.is_empty() {
        state.snapshot.extension_path.as_str()
    } else if !state.snapshot.global_storage_path.is_empty() {
        state.snapshot.global_storage_path.as_str()
    } else {
        return Err("Extension directory is not configured for local SQLite storage".to_string());
    };
    let db_name = sanitize_db_filename(
        params
            .get("dbName")
            .and_then(Value::as_str)
            .unwrap_or("data.db"),
    );
    let base_dir = PathBuf::from(base_str);
    let already_data_dir = base_dir
        .file_name()
        .map(|n| n.to_string_lossy().eq_ignore_ascii_case("data"))
        .unwrap_or(false);
    let data_dir = if already_data_dir {
        base_dir.clone()
    } else {
        base_dir.join("data")
    };
    let _ = fs::create_dir_all(&data_dir);
    let db_path = data_dir.join(&db_name);

    // Auto-migrate legacy `<extensionDir>/<dbName>` -> `<extensionDir>/data/<dbName>`
    if !already_data_dir {
        let legacy_path = base_dir.join(&db_name);
        if legacy_path.exists() && !db_path.exists() {
            if fs::rename(&legacy_path, &db_path).is_ok() {
                for suffix in ["-wal", "-shm"] {
                    let legacy_sidecar = PathBuf::from(format!("{}{}", legacy_path.display(), suffix));
                    let next_sidecar = PathBuf::from(format!("{}{}", db_path.display(), suffix));
                    if legacy_sidecar.exists() && !next_sidecar.exists() {
                        let _ = fs::rename(&legacy_sidecar, &next_sidecar);
                    }
                }
            }
        }
    }

    Ok(db_path)
}

fn fuzzy_score(query_lower: &str, haystack_lower: &str) -> Option<f64> {
    if query_lower.is_empty() {
        return Some(1.0);
    }
    if haystack_lower == query_lower {
        return Some(1000.0);
    }
    if let Some(pos) = haystack_lower.find(query_lower) {
        return Some(500.0 - (pos as f64).min(400.0));
    }
    let mut score = 0.0;
    let mut consecutive = 0.0;
    let mut h_chars = haystack_lower.chars().peekable();
    for q in query_lower.chars() {
        let mut matched = false;
        while let Some(h) = h_chars.next() {
            if h == q {
                consecutive += 1.0;
                score += 10.0 + consecutive * 4.0;
                matched = true;
                break;
            }
            consecutive = 0.0;
        }
        if !matched {
            return None;
        }
    }
    Some(score)
}

fn lttb_downsample_native(xs: &[f64], ys: &[f64], threshold: usize) -> (Vec<f64>, Vec<f64>) {
    let n = xs.len().min(ys.len());
    if threshold >= n || threshold < 3 {
        return (xs[..n].to_vec(), ys[..n].to_vec());
    }
    let mut out_x = Vec::with_capacity(threshold);
    let mut out_y = Vec::with_capacity(threshold);
    let bucket_size = (n - 2) as f64 / (threshold - 2) as f64;
    let mut a: usize = 0;
    out_x.push(xs[0]);
    out_y.push(ys[0]);

    for i in 0..(threshold - 2) {
        let avg_start = (((i + 1) as f64) * bucket_size).floor() as usize + 1;
        let avg_end = ((((i + 2) as f64) * bucket_size).floor() as usize + 1).min(n);
        let avg_len = avg_end.saturating_sub(avg_start).max(1) as f64;
        let mut avg_x = 0.0;
        let mut avg_y = 0.0;
        for j in avg_start..avg_end {
            avg_x += xs[j];
            avg_y += ys[j];
        }
        avg_x /= avg_len;
        avg_y /= avg_len;

        let range_offs = ((i as f64) * bucket_size).floor() as usize + 1;
        let range_to = (((i + 1) as f64) * bucket_size).floor() as usize + 1;
        let range_to = range_to.min(n - 1).max(range_offs + 1);

        let ax = xs[a];
        let ay = ys[a];
        let mut max_area = -1.0_f64;
        let mut next_a = range_offs;
        for j in range_offs..range_to {
            let area = ((ax - avg_x) * (ys[j] - ay) - (ax - xs[j]) * (avg_y - ay)).abs() * 0.5;
            if area > max_area {
                max_area = area;
                next_a = j;
            }
        }
        out_x.push(xs[next_a]);
        out_y.push(ys[next_a]);
        a = next_a;
    }

    out_x.push(xs[n - 1]);
    out_y.push(ys[n - 1]);
    (out_x, out_y)
}

unsafe extern "C" fn host_call_trampoline(
    method_ptr: *const c_char,
    params_ptr: *const c_char,
) -> *mut c_char {
    let method = if method_ptr.is_null() {
        String::new()
    } else {
        CStr::from_ptr(method_ptr).to_string_lossy().into_owned()
    };
    let params_str = if params_ptr.is_null() {
        "{}".to_string()
    } else {
        CStr::from_ptr(params_ptr).to_string_lossy().into_owned()
    };
    let params: Value = serde_json::from_str(&params_str).unwrap_or_else(|_| json!({}));

    let response = ACTIVE_CALL.with(|cell| {
        let mut guard = cell.borrow_mut();
        let Some(state) = guard.as_mut() else {
            return json!({ "ok": false, "error": "No active extension call context" });
        };

        match method.as_str() {
            // ---------------- Context: GlobalState & Secrets ----------------
            "context.globalState.keys" => {
                let keys: Vec<String> = state.snapshot.global_state.keys().cloned().collect();
                json!({ "ok": true, "keys": keys })
            }
            "context.globalState.get" => {
                let key = params.get("key").and_then(Value::as_str).unwrap_or("");
                let val = state
                    .snapshot
                    .global_state
                    .get(key)
                    .cloned()
                    .unwrap_or(Value::Null);
                json!({ "ok": true, "value": val })
            }
            "context.globalState.update" => {
                if let Some(key) = params.get("key").and_then(Value::as_str) {
                    let val = params.get("value").cloned().unwrap_or(Value::Null);
                    if val.is_null() {
                        state.snapshot.global_state.remove(key);
                    } else {
                        state.snapshot.global_state.insert(key.to_string(), val);
                    }
                }
                state.host_calls.push(NativeHostCall {
                    method: method.clone(),
                    params_json: params_str.clone(),
                });
                json!({ "ok": true })
            }
            "context.secrets.get" => {
                let key = params.get("key").and_then(Value::as_str).unwrap_or("");
                let val = state
                    .snapshot
                    .secrets
                    .get(key)
                    .cloned()
                    .map(Value::String)
                    .unwrap_or(Value::Null);
                json!({ "ok": true, "value": val })
            }
            "context.secrets.store" => {
                if let (Some(key), Some(val)) = (
                    params.get("key").and_then(Value::as_str),
                    params.get("value").and_then(Value::as_str),
                ) {
                    state
                        .snapshot
                        .secrets
                        .insert(key.to_string(), val.to_string());
                }
                state.host_calls.push(NativeHostCall {
                    method: method.clone(),
                    params_json: params_str.clone(),
                });
                json!({ "ok": true })
            }
            "context.secrets.delete" => {
                if let Some(key) = params.get("key").and_then(Value::as_str) {
                    state.snapshot.secrets.remove(key);
                }
                state.host_calls.push(NativeHostCall {
                    method: method.clone(),
                    params_json: params_str.clone(),
                });
                json!({ "ok": true })
            }

            // ---------------- Commands ----------------
            "commands.registerCommand" => {
                if let Some(cmd) = params.get("command").and_then(Value::as_str) {
                    if !cmd.is_empty() && !state.registered_commands.iter().any(|c| c == cmd) {
                        state.registered_commands.push(cmd.to_string());
                    }
                }
                json!({ "ok": true })
            }
            "commands.unregisterCommand" => {
                if let Some(cmd) = params.get("command").and_then(Value::as_str) {
                    state.registered_commands.retain(|c| c != cmd);
                }
                state.host_calls.push(NativeHostCall {
                    method: method.clone(),
                    params_json: params_str.clone(),
                });
                json!({ "ok": true })
            }
            "commands.getCommands" => {
                let filter_internal = params
                    .get("filterInternal")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                let mut cmds: Vec<String> = state.snapshot.commands.clone();
                for c in &state.registered_commands {
                    if !cmds.iter().any(|x| x == c) {
                        cmds.push(c.clone());
                    }
                }
                if filter_internal {
                    cmds.retain(|c| !c.starts_with('_'));
                }
                json!({ "ok": true, "commands": cmds })
            }

            // ---------------- Workspace Configuration & FileSystem ----------------
            "workspace.getConfiguration" => {
                let key = params.get("key").and_then(Value::as_str).unwrap_or("");
                let val = state
                    .snapshot
                    .settings
                    .get(key)
                    .cloned()
                    .unwrap_or(Value::Null);
                json!({ "ok": true, "value": val })
            }
            "workspace.updateConfiguration" => {
                if let Some(key) = params.get("key").and_then(Value::as_str) {
                    let val = params.get("value").cloned().unwrap_or(Value::Null);
                    state.snapshot.settings.insert(key.to_string(), val);
                }
                state.host_calls.push(NativeHostCall {
                    method: method.clone(),
                    params_json: params_str.clone(),
                });
                json!({ "ok": true })
            }
            "workspace.fs.readFile" => {
                let target = params.get("path").and_then(Value::as_str).unwrap_or("");
                match authorize_workspace_fs(state, "readFile", target, false) {
                    Ok(safe_path) => match fs::read_to_string(&safe_path) {
                        Ok(content) => json!({ "ok": true, "content": content }),
                        Err(e) => json!({ "ok": false, "error": e.to_string() }),
                    },
                    Err(e) => json!({ "ok": false, "error": e }),
                }
            }
            "workspace.fs.writeFile" => {
                let target = params.get("path").and_then(Value::as_str).unwrap_or("");
                let content = params.get("content").and_then(Value::as_str).unwrap_or("");
                match authorize_workspace_fs(state, "writeFile", target, false) {
                    Ok(safe_path) => match obox_fs::write_file_atomic(&safe_path, content.as_bytes()) {
                        Ok(()) => json!({ "ok": true }),
                        Err(e) => json!({ "ok": false, "error": e }),
                    },
                    Err(e) => json!({ "ok": false, "error": e }),
                }
            }
            "workspace.fs.stat" => {
                let target = params.get("path").and_then(Value::as_str).unwrap_or("");
                match authorize_workspace_fs(state, "stat", target, false) {
                    Ok(safe_path) => match obox_fs::stat_path(&safe_path) {
                        Ok(info) => json!({
                            "ok": true,
                            "stat": {
                                "isFile": info.is_file,
                                "isDirectory": info.is_directory,
                                "size": info.size,
                                "ctime": info.ctime_ms,
                                "mtime": info.mtime_ms
                            }
                        }),
                        Err(e) => json!({ "ok": false, "error": e }),
                    },
                    Err(e) => json!({ "ok": false, "error": e }),
                }
            }
            "workspace.fs.readDirectory" => {
                let target = params.get("path").and_then(Value::as_str).unwrap_or("");
                match authorize_workspace_fs(state, "readDirectory", target, false) {
                    Ok(safe_path) => match obox_fs::read_dir_entries(&safe_path) {
                        Ok(entries) => {
                            let mapped: Vec<Value> = entries
                                .into_iter()
                                .map(|e| json!({ "name": e.name, "type": e.entry_type }))
                                .collect();
                            json!({ "ok": true, "entries": mapped })
                        }
                        Err(e) => json!({ "ok": false, "error": e }),
                    },
                    Err(e) => json!({ "ok": false, "error": e }),
                }
            }
            "workspace.fs.createDirectory" => {
                let target = params.get("path").and_then(Value::as_str).unwrap_or("");
                match authorize_workspace_fs(state, "createDirectory", target, false) {
                    Ok(safe_path) => match fs::create_dir_all(&safe_path) {
                        Ok(()) => json!({ "ok": true }),
                        Err(e) => json!({ "ok": false, "error": e.to_string() }),
                    },
                    Err(e) => json!({ "ok": false, "error": e }),
                }
            }
            "workspace.fs.delete" => {
                let target = params.get("path").and_then(Value::as_str).unwrap_or("");
                let recursive = params
                    .get("recursive")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                match authorize_workspace_fs(state, "delete", target, recursive) {
                    Ok(safe_path) => {
                        let res = if safe_path.is_dir() {
                            if recursive {
                                fs::remove_dir_all(&safe_path)
                            } else {
                                fs::remove_dir(&safe_path)
                            }
                        } else {
                            fs::remove_file(&safe_path)
                        };
                        match res {
                            Ok(()) => json!({ "ok": true }),
                            Err(e) => json!({ "ok": false, "error": e.to_string() }),
                        }
                    }
                    Err(e) => json!({ "ok": false, "error": e }),
                }
            }

            // ---------------- Snapshot Read Queries ----------------
            "extensions.all" => {
                json!({ "ok": true, "extensions": state.snapshot.extensions })
            }
            "extensions.getExtension" => {
                let ext_id = params
                    .get("extensionId")
                    .and_then(Value::as_str)
                    .unwrap_or("");
                let found = state
                    .snapshot
                    .extensions
                    .iter()
                    .find(|e| e.get("id").and_then(Value::as_str) == Some(ext_id))
                    .cloned()
                    .unwrap_or(Value::Null);
                json!({ "ok": true, "extension": found })
            }
            "apps.getAll" => json!({ "ok": true, "apps": state.snapshot.apps }),
            "themes.getAll" => json!({ "ok": true, "themes": state.snapshot.themes }),
            "themes.getActiveTheme" => {
                json!({ "ok": true, "theme": state.snapshot.active_theme })
            }
            "search.getProviders" => {
                json!({ "ok": true, "providers": state.snapshot.search_providers })
            }
            "keybindings.list" => {
                json!({ "ok": true, "keybindings": state.snapshot.keybindings })
            }
            "tray.listMenuItems" => {
                json!({ "ok": true, "items": state.snapshot.tray_menu_items })
            }
            "window.getOpenWindows" => {
                json!({ "ok": true, "windows": state.snapshot.open_windows })
            }

            // ---------------- Local SQLite3 Database (`obox.db`) ----------------
            "db.open" => match resolve_ext_db_path(state, &params) {
                Ok(db_path) => match obox_sqlite::sqlite_open(&db_path) {
                    Ok(opened) => json!({
                        "ok": true,
                        "dbPath": opened,
                        "engine": "rust-sqlite"
                    }),
                    Err(e) => json!({ "ok": false, "error": e }),
                },
                Err(e) => json!({ "ok": false, "error": e }),
            },
            "db.exec" => match resolve_ext_db_path(state, &params) {
                Ok(db_path) => {
                    let sql = params.get("sql").and_then(Value::as_str).unwrap_or("");
                    match obox_sqlite::sqlite_exec(&db_path, sql) {
                        Ok(ok) => json!({ "ok": ok }),
                        Err(e) => json!({ "ok": false, "error": e }),
                    }
                }
                Err(e) => json!({ "ok": false, "error": e }),
            },
            "db.run" => match resolve_ext_db_path(state, &params) {
                Ok(db_path) => {
                    let sql = params.get("sql").and_then(Value::as_str).unwrap_or("");
                    let params_val = params.get("params").cloned().unwrap_or_else(|| json!([]));
                    let p_str = params_val.to_string();
                    match obox_sqlite::sqlite_run(&db_path, sql, Some(&p_str)) {
                        Ok(res) => json!({
                            "ok": true,
                            "changes": res.changes,
                            "lastInsertRowid": res.last_insert_rowid
                        }),
                        Err(e) => json!({ "ok": false, "error": e }),
                    }
                }
                Err(e) => json!({ "ok": false, "error": e }),
            },
            "db.query" => match resolve_ext_db_path(state, &params) {
                Ok(db_path) => {
                    let sql = params.get("sql").and_then(Value::as_str).unwrap_or("");
                    let params_val = params.get("params").cloned().unwrap_or_else(|| json!([]));
                    let p_str = params_val.to_string();
                    match obox_sqlite::sqlite_query(&db_path, sql, Some(&p_str)) {
                        Ok(rows_json) => {
                            let rows: Value =
                                serde_json::from_str(&rows_json).unwrap_or_else(|_| json!([]));
                            json!({ "ok": true, "rows": rows })
                        }
                        Err(e) => json!({ "ok": false, "error": e }),
                    }
                }
                Err(e) => json!({ "ok": false, "error": e }),
            },
            "db.close" => match resolve_ext_db_path(state, &params) {
                Ok(db_path) => match obox_sqlite::sqlite_close(&db_path) {
                    Ok(closed) => json!({ "ok": closed }),
                    Err(e) => json!({ "ok": false, "error": e }),
                },
                Err(e) => json!({ "ok": false, "error": e }),
            },

            // ---------------- Native (`obox.native`: info, tasks, render, compute) ----------------
            "native.getInfo" => json!({
                "available": true,
                "version": env!("CARGO_PKG_VERSION"),
                "os": std::env::consts::OS,
                "arch": std::env::consts::ARCH,
                "crates": [
                    "obox-ext-host",
                    "obox-fs",
                    "obox-render",
                    "obox-sqlite",
                    "obox-tasks"
                ]
            }),
            "native.tasks.submit" => {
                let kind = params
                    .get("kind")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let payload_json = params
                    .get("payload")
                    .filter(|v| !v.is_null())
                    .map(|v| v.to_string());
                match obox_tasks::submit_task(kind, payload_json) {
                    Ok(snap) => serde_json::to_value(snap).unwrap_or_else(|_| json!({ "ok": true })),
                    Err(e) => json!({ "ok": false, "error": e }),
                }
            }
            "native.tasks.get" => {
                let task_id = params.get("taskId").and_then(Value::as_str).unwrap_or("");
                let task = obox_tasks::get_task(task_id)
                    .and_then(|s| serde_json::to_value(s).ok())
                    .unwrap_or(Value::Null);
                json!({ "ok": true, "task": task })
            }
            "native.tasks.list" => {
                let tasks: Vec<Value> = obox_tasks::list_tasks()
                    .into_iter()
                    .filter_map(|s| serde_json::to_value(s).ok())
                    .collect();
                json!({ "ok": true, "tasks": tasks })
            }
            "native.tasks.cancel" => {
                let task_id = params.get("taskId").and_then(Value::as_str).unwrap_or("");
                json!({ "ok": true, "cancelled": obox_tasks::cancel_task(task_id) })
            }
            "native.tasks.clearFinished" => {
                json!({ "ok": true, "cleared": obox_tasks::clear_finished_tasks() })
            }
            "native.render.waveform" => {
                match serde_json::from_value::<obox_render::WaveformRenderOptions>(params.clone()) {
                    Ok(opts) => match obox_render::render_waveform_offscreen(&opts) {
                        Ok(frame) => serde_json::to_value(frame).unwrap_or(Value::Null),
                        Err(e) => json!({ "ok": false, "error": e }),
                    },
                    Err(e) => json!({ "ok": false, "error": format!("Invalid waveform options: {e}") }),
                }
            }
            "native.render.heatmap" => {
                match serde_json::from_value::<obox_render::HeatmapRenderOptions>(params.clone()) {
                    Ok(opts) => match obox_render::render_heatmap_offscreen(&opts) {
                        Ok(frame) => serde_json::to_value(frame).unwrap_or(Value::Null),
                        Err(e) => json!({ "ok": false, "error": e }),
                    },
                    Err(e) => json!({ "ok": false, "error": format!("Invalid heatmap options: {e}") }),
                }
            }
            "native.render.processRgba" => {
                let rgba: Vec<u8> = params
                    .get("rgba")
                    .and_then(Value::as_array)
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|v| v.as_u64().map(|n| n as u8))
                            .collect()
                    })
                    .unwrap_or_default();
                let width = params.get("width").and_then(Value::as_u64).unwrap_or(0) as u32;
                let height = params.get("height").and_then(Value::as_u64).unwrap_or(0) as u32;
                let opts_val = params.get("options").cloned().unwrap_or_else(|| json!({}));
                match serde_json::from_value::<obox_render::ImageFilterOptions>(opts_val) {
                    Ok(opts) => match obox_render::process_rgba_offscreen(&rgba, width, height, &opts)
                    {
                        Ok(frame) => serde_json::to_value(frame).unwrap_or(Value::Null),
                        Err(e) => json!({ "ok": false, "error": e }),
                    },
                    Err(e) => json!({ "ok": false, "error": format!("Invalid image filter options: {e}") }),
                }
            }
            "native.render.encodePng" => {
                let rgba: Vec<u8> = params
                    .get("rgba")
                    .and_then(Value::as_array)
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|v| v.as_u64().map(|n| n as u8))
                            .collect()
                    })
                    .unwrap_or_default();
                let width = params.get("width").and_then(Value::as_u64).unwrap_or(0) as u32;
                let height = params.get("height").and_then(Value::as_u64).unwrap_or(0) as u32;
                match obox_render::encode_rgba_to_png(&rgba, width, height) {
                    Ok(png) => json!({ "ok": true, "png": png }),
                    Err(e) => json!({ "ok": false, "error": e }),
                }
            }
            "native.compute.getBackendInfo" => json!({
                "backend": "rust-native",
                "wasmAvailable": false,
                "nativeAvailable": true,
                "os": std::env::consts::OS,
                "arch": std::env::consts::ARCH
            }),
            "native.compute.fuzzySearch" => {
                let started = std::time::Instant::now();
                let query = params
                    .get("query")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim()
                    .to_lowercase();
                let limit = params
                    .get("limit")
                    .and_then(Value::as_u64)
                    .unwrap_or(50) as usize;
                let items = params
                    .get("items")
                    .and_then(Value::as_array)
                    .cloned()
                    .unwrap_or_default();
                let mut scored: Vec<(f64, String)> = Vec::new();
                for item in &items {
                    let id = item
                        .get("id")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    let label = item
                        .get("label")
                        .or_else(|| item.get("title"))
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let hay = format!(
                        "{} {}",
                        label,
                        item.get("keywords")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                    )
                    .to_lowercase();
                    if let Some(score) = fuzzy_score(&query, &hay) {
                        scored.push((score, id));
                    }
                }
                scored.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
                let matches: Vec<Value> = scored
                    .into_iter()
                    .take(limit)
                    .map(|(score, id)| json!({ "id": id, "score": score }))
                    .collect();
                json!({
                    "matches": matches,
                    "backend": "rust-native",
                    "durationMs": started.elapsed().as_secs_f64() * 1000.0
                })
            }
            "native.compute.lttbDownsample" => {
                let started = std::time::Instant::now();
                let xs: Vec<f64> = params
                    .get("xs")
                    .and_then(Value::as_array)
                    .map(|a| a.iter().filter_map(Value::as_f64).collect())
                    .unwrap_or_default();
                let ys: Vec<f64> = params
                    .get("ys")
                    .and_then(Value::as_array)
                    .map(|a| a.iter().filter_map(Value::as_f64).collect())
                    .unwrap_or_default();
                let threshold = params
                    .get("threshold")
                    .and_then(Value::as_u64)
                    .unwrap_or(100) as usize;
                let (ox, oy) = lttb_downsample_native(&xs, &ys, threshold);
                json!({
                    "xs": ox,
                    "ys": oy,
                    "backend": "rust-native",
                    "durationMs": started.elapsed().as_secs_f64() * 1000.0
                })
            }
            "native.compute.formatJson" => {
                let started = std::time::Instant::now();
                let raw = params.get("raw").and_then(Value::as_str).unwrap_or("");
                match serde_json::from_str::<Value>(raw) {
                    Ok(val) => {
                        let formatted = serde_json::to_string_pretty(&val).unwrap_or_default();
                        json!({
                            "ok": true,
                            "formatted": formatted,
                            "backend": "rust-native",
                            "durationMs": started.elapsed().as_secs_f64() * 1000.0
                        })
                    }
                    Err(e) => json!({
                        "ok": false,
                        "error": e.to_string(),
                        "backend": "rust-native",
                        "durationMs": started.elapsed().as_secs_f64() * 1000.0
                    }),
                }
            }
            "native.compute.filterTextLines" => {
                let started = std::time::Instant::now();
                let text = params.get("text").and_then(Value::as_str).unwrap_or("");
                let pattern = params.get("pattern").and_then(Value::as_str).unwrap_or("");
                let case_sensitive = params
                    .get("caseSensitive")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                let max_matches = params
                    .get("maxMatches")
                    .and_then(Value::as_u64)
                    .unwrap_or(1000) as usize;
                let needle = if case_sensitive {
                    pattern.to_string()
                } else {
                    pattern.to_lowercase()
                };
                let mut matched_lines: Vec<Value> = Vec::new();
                for (idx, line) in text.lines().enumerate() {
                    let hit = if needle.is_empty() {
                        true
                    } else if case_sensitive {
                        line.contains(&needle)
                    } else {
                        line.to_lowercase().contains(&needle)
                    };
                    if hit {
                        matched_lines.push(json!({ "lineNumber": idx + 1, "text": line }));
                        if matched_lines.len() >= max_matches {
                            break;
                        }
                    }
                }
                json!({
                    "matches": matched_lines,
                    "backend": "rust-native",
                    "durationMs": started.elapsed().as_secs_f64() * 1000.0
                })
            }

            // ---------------- Python 3.14t (.pyd) & Matplotlib WebAgg ----------------
            "python.getRuntimeInfo" => call_py_bridge_runtime_info(),
            "python.exec" => {
                let code = params.get("code").and_then(Value::as_str).unwrap_or("");
                let globals_val = params
                    .get("globals")
                    .or_else(|| params.get("options").and_then(|o| o.get("globals")));
                let globals_json = globals_val
                    .filter(|v| !v.is_null())
                    .map(|v| v.to_string());
                call_py_bridge_exec(code, globals_json.as_deref())
            }
            "python.matplotlib.webaggCommand" => call_py_bridge_webagg(&params),
            "python.matplotlib.renderPng" => {
                let mut cmd = params.as_object().cloned().unwrap_or_default();
                cmd.insert("op".to_string(), json!("render_png"));
                call_py_bridge_webagg(&Value::Object(cmd))
            }
            "python.matplotlib.renderToCanvas" => {
                let mut cmd = params.as_object().cloned().unwrap_or_default();
                cmd.insert("op".to_string(), json!("render"));
                call_py_bridge_webagg(&Value::Object(cmd))
            }
            "python.matplotlib.toolbarAction" => {
                let action = params.get("action").and_then(Value::as_str).unwrap_or("home");
                call_py_bridge_webagg(&json!({ "op": "toolbar", "action": action }))
            }
            "python.matplotlib.getToolbarState" => {
                call_py_bridge_webagg(&json!({ "op": "get_state" }))
            }
            "python.matplotlib.adjustSubplots" => {
                let sub = params.get("params").cloned().unwrap_or_else(|| params.clone());
                call_py_bridge_webagg(&json!({ "op": "subplots", "params": sub }))
            }
            "python.matplotlib.toggleGrid" => {
                let enabled = params
                    .get("enabled")
                    .and_then(Value::as_bool)
                    .unwrap_or(true);
                call_py_bridge_webagg(&json!({ "op": "grid", "enabled": enabled }))
            }
            "python.matplotlib.exportPngBase64" => {
                let dpi = params.get("dpi").and_then(Value::as_u64).unwrap_or(200);
                call_py_bridge_webagg(&json!({ "op": "export_png", "dpi": dpi }))
            }
            "python.matplotlib.dispose" => {
                call_py_bridge_webagg(&json!({ "op": "dispose" }))
            }
            "python.listPackages" => call_internal_host_bridge("GET", "/python/packages", None),
            "python.callFile" => {
                let timeout_secs = params
                    .get("timeoutMs")
                    .and_then(Value::as_u64)
                    .map(|ms| (ms / 1000).saturating_add(15).max(30))
                    .unwrap_or(125);
                call_internal_host_bridge_with_timeout(
                    "POST",
                    "/python/call-file",
                    Some(&params),
                    timeout_secs,
                )
            }
            "python.runFile" => {
                let timeout_secs = params
                    .get("timeoutMs")
                    .and_then(Value::as_u64)
                    .map(|ms| (ms / 1000).saturating_add(15).max(30))
                    .unwrap_or(125);
                call_internal_host_bridge_with_timeout(
                    "POST",
                    "/python/run-file",
                    Some(&params),
                    timeout_secs,
                )
            }
            "python.compileToPyd" => {
                let timeout_secs = params
                    .get("timeoutMs")
                    .and_then(Value::as_u64)
                    .map(|ms| (ms / 1000).saturating_add(20).max(60))
                    .unwrap_or(320);
                call_internal_host_bridge_with_timeout(
                    "POST",
                    "/python/compile-pyd",
                    Some(&params),
                    timeout_secs,
                )
            }

            // ---------------- Network (Auto-Proxied), Single-Turn AI & Desktop Notifications ----------------
            "net.fetch" => call_internal_host_bridge("POST", "/net/fetch", Some(&params)),
            "net.getProxyConfig" => call_internal_host_bridge("GET", "/net/proxy-config", None),
            "ai.chat" => call_internal_host_bridge("POST", "/ai/chat", Some(&params)),
            "ai.getConfig" => call_internal_host_bridge("GET", "/ai/config", None),
            "ai.listModels" => call_internal_host_bridge("GET", "/ai/models", None),
            "window.showNotification" => {
                if std::env::var("OBOX_HOST_BRIDGE_URL").is_ok() {
                    call_internal_host_bridge("POST", "/notification/show", Some(&params))
                } else {
                    state.host_calls.push(NativeHostCall {
                        method: method.clone(),
                        params_json: params_str.clone(),
                    });
                    json!({ "ok": true, "id": params.get("id").cloned().unwrap_or_else(|| json!("")) })
                }
            }
            "window.closeNotification" => {
                if std::env::var("OBOX_HOST_BRIDGE_URL").is_ok() {
                    call_internal_host_bridge("POST", "/notification/close", Some(&params))
                } else {
                    state.host_calls.push(NativeHostCall {
                        method: method.clone(),
                        params_json: params_str.clone(),
                    });
                    json!({ "ok": true })
                }
            }
            "env.selectScreenRegion" => {
                if std::env::var("OBOX_HOST_BRIDGE_URL").is_ok() {
                    call_internal_host_bridge_with_timeout(
                        "POST",
                        "/env/select-screen-region",
                        Some(&params),
                        300,
                    )
                } else {
                    json!({
                        "ok": false,
                        "canceled": true,
                        "error": "Screen region selection overlay requires Electron main bridge."
                    })
                }
            }
            "env.setRecordingIndicator" => {
                if std::env::var("OBOX_HOST_BRIDGE_URL").is_ok() {
                    call_internal_host_bridge("POST", "/env/recording-indicator", Some(&params))
                } else {
                    state.host_calls.push(NativeHostCall {
                        method: method.clone(),
                        params_json: params_str.clone(),
                    });
                    json!({ "ok": true })
                }
            }
            "env.clipboard.writeImage" => {
                if std::env::var("OBOX_HOST_BRIDGE_URL").is_ok() {
                    call_internal_host_bridge("POST", "/env/clipboard-write-image", Some(&params))
                } else {
                    state.host_calls.push(NativeHostCall {
                        method: method.clone(),
                        params_json: params_str.clone(),
                    });
                    json!({ "ok": true })
                }
            }
            "window.showSaveDialog" => {
                if std::env::var("OBOX_HOST_BRIDGE_URL").is_ok() {
                    call_internal_host_bridge_with_timeout(
                        "POST",
                        "/env/show-save-dialog",
                        Some(&params),
                        300,
                    )
                } else {
                    state.host_calls.push(NativeHostCall {
                        method: method.clone(),
                        params_json: params_str.clone(),
                    });
                    json!({ "ok": false, "canceled": true })
                }
            }

            // ---------------- Debug Runtime Metrics ----------------
            "debug.getRuntimeMetrics" => json!({
                "pid": std::process::id(),
                "platform": std::env::consts::OS,
                "arch": std::env::consts::ARCH,
                "activeExtensions": state.snapshot.extensions.len(),
                "loadedRustExtensions": list_loaded_rust_extensions().len()
            }),

            // ---------------- Renderer / UI Mutations (queued for replayNativeHostCalls) ----------------
            _ => {
                state.host_calls.push(NativeHostCall {
                    method: method.clone(),
                    params_json: params_str.clone(),
                });
                json!({ "ok": true })
            }
        }
    });

    CString::new(response.to_string())
        .unwrap_or_else(|_| CString::new("{\"ok\":false}").unwrap())
        .into_raw()
}

unsafe extern "C" fn host_free_trampoline(ptr: *mut c_char) {
    if !ptr.is_null() {
        let _ = CString::from_raw(ptr);
    }
}

fn host_vtable() -> OboxHostVTable {
    OboxHostVTable {
        abi_version: OBOX_EXT_ABI_VERSION,
        host_call: host_call_trampoline,
        host_free: host_free_trampoline,
    }
}

// ============================================================================
// Minimal zero-dependency cross-platform dynamic library loader
//
// IMPORTANT: Rust `cdylib` extensions may own thread-local storage, static
// globals, or background threads. Unmapping their executable pages via
// `FreeLibrary` / `dlclose` before process termination can cause fatal access
// violations (0xC0000005) or hung processes on shutdown/restart.
//
// Therefore we:
//  1. Shadow-copy the binary into a process-scoped temp cache before loading,
//     so the original file inside `~/obox/extensions/<ext>` is NEVER locked on
//     Windows (enabling clean uninstall/upgrade at any time).
//  2. Keep loaded module handles pinned in a process-lifetime cache so code
//     pages remain valid until OS process teardown.
// ============================================================================

#[cfg(windows)]
mod dynlib {
    use std::ffi::{c_void, CString, OsStr};
    use std::os::raw::c_char;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    #[link(name = "kernel32")]
    extern "system" {
        fn LoadLibraryW(lp_lib_file_name: *const u16) -> *mut c_void;
        fn GetProcAddress(h_module: *mut c_void, lp_proc_name: *const c_char) -> *mut c_void;
    }

    pub struct NativeLibrary {
        handle: *mut c_void,
    }

    unsafe impl Send for NativeLibrary {}
    unsafe impl Sync for NativeLibrary {}

    impl NativeLibrary {
        pub unsafe fn open(path: &Path) -> Result<Self, String> {
            let wide: Vec<u16> = OsStr::new(path)
                .encode_wide()
                .chain(std::iter::once(0))
                .collect();
            let handle = LoadLibraryW(wide.as_ptr());
            if handle.is_null() {
                return Err(format!(
                    "Failed to load Windows DLL extension: {}",
                    path.display()
                ));
            }
            Ok(Self { handle })
        }

        pub unsafe fn get_symbol(&self, name: &str) -> Result<*mut c_void, String> {
            let c_name = CString::new(name).map_err(|e| e.to_string())?;
            let sym = GetProcAddress(self.handle, c_name.as_ptr());
            if sym.is_null() {
                return Err(format!("Missing required Rust extension symbol \"{name}\""));
            }
            Ok(sym)
        }
    }
}

#[cfg(unix)]
mod dynlib {
    use std::ffi::{c_void, CStr, CString};
    use std::os::raw::c_char;
    use std::os::unix::ffi::OsStrExt;
    use std::path::Path;

    const RTLD_NOW: i32 = 2;

    #[cfg_attr(target_os = "linux", link(name = "dl"))]
    extern "C" {
        fn dlopen(filename: *const c_char, flags: i32) -> *mut c_void;
        fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
        fn dlerror() -> *const c_char;
    }

    pub struct NativeLibrary {
        handle: *mut c_void,
    }

    unsafe impl Send for NativeLibrary {}
    unsafe impl Sync for NativeLibrary {}

    impl NativeLibrary {
        pub unsafe fn open(path: &Path) -> Result<Self, String> {
            let c_path = CString::new(path.as_os_str().as_bytes())
                .map_err(|_| "Extension library path contains NUL byte".to_string())?;
            let handle = dlopen(c_path.as_ptr(), RTLD_NOW);
            if handle.is_null() {
                let err_ptr = dlerror();
                let err_msg = if err_ptr.is_null() {
                    format!("Failed to load native library {}", path.display())
                } else {
                    CStr::from_ptr(err_ptr).to_string_lossy().into_owned()
                };
                return Err(err_msg);
            }
            Ok(Self { handle })
        }

        pub unsafe fn get_symbol(&self, name: &str) -> Result<*mut c_void, String> {
            let c_name = CString::new(name).map_err(|e| e.to_string())?;
            let sym = dlsym(self.handle, c_name.as_ptr());
            if sym.is_null() {
                return Err(format!("Missing required Rust extension symbol \"{name}\""));
            }
            Ok(sym)
        }
    }
}

type AbiVersionFn = unsafe extern "C" fn() -> u32;
type ActivateFn = unsafe extern "C" fn(*const c_char, OboxHostVTable) -> *mut c_char;
type InvokeCommandFn = unsafe extern "C" fn(*const c_char, *const c_char) -> *mut c_char;
type DeactivateFn = unsafe extern "C" fn() -> *mut c_char;
type FreeStringFn = unsafe extern "C" fn(*mut c_char);

struct LoadedRustExtension {
    _lib: Arc<dynlib::NativeLibrary>,
    entry_path: String,
    snapshot: RwLock<ContextSnapshot>,
    invoke_fn: Option<InvokeCommandFn>,
    deactivate_fn: DeactivateFn,
    free_fn: Option<FreeStringFn>,
}

static LOADED_EXTENSIONS: OnceLock<Mutex<HashMap<String, Arc<LoadedRustExtension>>>> =
    OnceLock::new();
static PINNED_LIBRARIES: OnceLock<Mutex<HashMap<String, Arc<dynlib::NativeLibrary>>>> =
    OnceLock::new();

fn loaded_registry() -> &'static Mutex<HashMap<String, Arc<LoadedRustExtension>>> {
    LOADED_EXTENSIONS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn pinned_libraries() -> &'static Mutex<HashMap<String, Arc<dynlib::NativeLibrary>>> {
    PINNED_LIBRARIES.get_or_init(|| Mutex::new(HashMap::new()))
}

fn sanitize_cache_segment(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "ext".to_string()
    } else {
        cleaned
    }
}

/// Shadow-copies the native extension binary into a temp cache keyed by
/// `(extension_id, file_size, mtime_ms)` so the original DLL/SO inside
/// `~/obox/extensions/` is never locked on Windows and identical versions reuse
/// the already-mapped module handle safely.
fn open_or_reuse_library(
    extension_id: &str,
    entry_path: &Path,
) -> Result<Arc<dynlib::NativeLibrary>, String> {
    let meta = fs::metadata(entry_path)
        .map_err(|e| format!("Failed to stat Rust extension {}: {e}", entry_path.display()))?;
    let size = meta.len();
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let cache_key = format!("{}|{}|{}|{}", extension_id, entry_path.display(), size, mtime_ms);

    if let Ok(guard) = pinned_libraries().lock() {
        if let Some(existing) = guard.get(&cache_key) {
            return Ok(Arc::clone(existing));
        }
    }

    let load_target = {
        let ext_suffix = entry_path
            .extension()
            .and_then(|e| e.to_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("dll");
        let cache_dir = std::env::temp_dir()
            .join("obox-native-ext")
            .join(format!("pid-{}", std::process::id()));
        let shadow_name = format!(
            "{}-{}-{}.{}",
            sanitize_cache_segment(extension_id),
            size,
            mtime_ms,
            ext_suffix
        );
        let shadow_path = cache_dir.join(shadow_name);
        if fs::create_dir_all(&cache_dir).is_ok() {
            if shadow_path.is_file() || fs::copy(entry_path, &shadow_path).is_ok() {
                shadow_path
            } else {
                entry_path.to_path_buf()
            }
        } else {
            entry_path.to_path_buf()
        }
    };

    let opened = Arc::new(unsafe { dynlib::NativeLibrary::open(&load_target) }?);
    if let Ok(mut guard) = pinned_libraries().lock() {
        guard.insert(cache_key, Arc::clone(&opened));
    }
    Ok(opened)
}

fn safe_resolve_child(base: &Path, rel: &str) -> Option<PathBuf> {
    let cleaned = rel.replace('\\', "/");
    let stripped = cleaned.strip_prefix("./").unwrap_or(&cleaned);
    let mut path = base.to_path_buf();
    for comp in Path::new(stripped).components() {
        match comp {
            Component::Normal(part) => path.push(part),
            Component::CurDir => {}
            _ => return None,
        }
    }
    if !path.starts_with(base) {
        return None;
    }
    Some(path)
}

/// Resolves the loadable Rust dynamic library entry (`index.dll` / `index.so` / `index.dylib`),
/// honoring `manifest.main` if specified, and reporting a clear message if only `index.rlib` exists.
pub fn resolve_rust_entry(extension_dir: &Path, entry_rel: Option<&str>) -> Result<PathBuf, String> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(rel) = entry_rel.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(resolved) = safe_resolve_child(extension_dir, rel) {
            if !rel.to_lowercase().ends_with(".rlib") {
                candidates.push(resolved);
            }
        }
    }

    #[cfg(target_os = "windows")]
    let defaults = ["index.dll", "libindex.dll"];
    #[cfg(target_os = "macos")]
    let defaults = ["index.dylib", "index.so", "libindex.dylib", "libindex.so"];
    #[cfg(all(unix, not(target_os = "macos")))]
    let defaults = ["index.so", "libindex.so"];

    for name in defaults {
        candidates.push(extension_dir.join(name));
    }

    for candidate in candidates {
        if candidate.is_file() {
            return Ok(candidate);
        }
    }

    if extension_dir.join("index.rlib").is_file()
        || entry_rel
            .map(|r| r.to_lowercase().ends_with(".rlib"))
            .unwrap_or(false)
    {
        return Err(
            "Found index.rlib (static Rust archive), which cannot be dynamically loaded at runtime without a companion dynamic library (index.dll / index.so / index.dylib). Build the extension with crate-type = [\"cdylib\", \"rlib\"]."
                .to_string(),
        );
    }

    Err(format!(
        "No Rust extension entry (index.dll / index.so / index.dylib) found in {}",
        extension_dir.display()
    ))
}

unsafe fn read_and_free(ptr: *mut c_char, free_fn: Option<FreeStringFn>) -> String {
    if ptr.is_null() {
        return String::new();
    }
    let s = CStr::from_ptr(ptr).to_string_lossy().into_owned();
    if let Some(free) = free_fn {
        free(ptr);
    }
    s
}

pub fn activate_rust_extension(
    extension_id: &str,
    extension_dir: &Path,
    entry_rel: Option<&str>,
    context_json: &str,
) -> NativeExtActionOutcome {
    let _ = deactivate_rust_extension(extension_id);

    let entry_path = match resolve_rust_entry(extension_dir, entry_rel) {
        Ok(p) => p,
        Err(err) => return NativeExtActionOutcome::fail(err),
    };
    let entry_path_str = entry_path.to_string_lossy().into_owned();

    let snapshot: ContextSnapshot = serde_json::from_str(context_json).unwrap_or_default();

    let lib = match open_or_reuse_library(extension_id, &entry_path) {
        Ok(l) => l,
        Err(err) => return NativeExtActionOutcome::fail(err),
    };

    let (abi_fn, activate_fn, invoke_fn, deactivate_fn, free_fn): (
        Option<AbiVersionFn>,
        ActivateFn,
        Option<InvokeCommandFn>,
        DeactivateFn,
        Option<FreeStringFn>,
    ) = unsafe {
        let abi = lib
            .get_symbol("obox_ext_abi_version")
            .ok()
            .map(|s| std::mem::transmute::<*mut c_void, AbiVersionFn>(s));
        let act = match lib
            .get_symbol("activate")
            .or_else(|_| lib.get_symbol("obox_ext_activate"))
        {
            Ok(s) => std::mem::transmute::<*mut c_void, ActivateFn>(s),
            Err(_) => {
                return NativeExtActionOutcome::fail(format!(
                    "Missing required Rust extension symbol \"activate\" in {}",
                    entry_path.display()
                ));
            }
        };
        let deact = match lib
            .get_symbol("deactivate")
            .or_else(|_| lib.get_symbol("obox_ext_deactivate"))
        {
            Ok(s) => std::mem::transmute::<*mut c_void, DeactivateFn>(s),
            Err(_) => {
                return NativeExtActionOutcome::fail(format!(
                    "Missing required Rust extension symbol \"deactivate\" in {}",
                    entry_path.display()
                ));
            }
        };
        let inv = lib
            .get_symbol("obox_ext_invoke_command")
            .ok()
            .map(|s| std::mem::transmute::<*mut c_void, InvokeCommandFn>(s));
        let free = lib
            .get_symbol("obox_ext_free_string")
            .ok()
            .map(|s| std::mem::transmute::<*mut c_void, FreeStringFn>(s));
        (abi, act, inv, deact, free)
    };

    if let Some(abi) = abi_fn {
        let abi_version = unsafe { abi() };
        if abi_version != OBOX_EXT_ABI_VERSION {
            return NativeExtActionOutcome::fail(format!(
                "Incompatible Rust extension ABI version {abi_version} (expected {OBOX_EXT_ABI_VERSION})"
            ));
        }
    }

    let c_ctx = match CString::new(context_json) {
        Ok(c) => c,
        Err(err) => return NativeExtActionOutcome::fail(err.to_string()),
    };

    ACTIVE_CALL.with(|cell| {
        *cell.borrow_mut() = Some(ActiveCallState {
            snapshot: snapshot.clone(),
            registered_commands: Vec::new(),
            host_calls: Vec::new(),
        });
    });

    let raw_out = unsafe {
        let ptr = activate_fn(c_ctx.as_ptr(), host_vtable());
        read_and_free(ptr, free_fn)
    };

    let (updated_snapshot, registered_commands, host_calls) = ACTIVE_CALL.with(|cell| {
        if let Some(state) = cell.borrow_mut().take() {
            (state.snapshot, state.registered_commands, state.host_calls)
        } else {
            (snapshot, Vec::new(), Vec::new())
        }
    });

    let parsed: Value = if raw_out.trim().is_empty() {
        json!({ "ok": true })
    } else {
        serde_json::from_str(&raw_out)
            .unwrap_or_else(|_| json!({ "ok": false, "error": "Invalid JSON returned from activate" }))
    };
    let ok = parsed.get("ok").and_then(Value::as_bool).unwrap_or(false);
    if !ok {
        let err = parsed
            .get("error")
            .and_then(Value::as_str)
            .unwrap_or("Rust extension activation failed")
            .to_string();
        return NativeExtActionOutcome {
            ok: false,
            entry_path: Some(entry_path_str),
            registered_commands,
            host_calls,
            result_json: None,
            error: Some(err),
        };
    }

    if let Ok(mut guard) = loaded_registry().lock() {
        guard.insert(
            extension_id.to_string(),
            Arc::new(LoadedRustExtension {
                _lib: lib,
                entry_path: entry_path_str.clone(),
                snapshot: RwLock::new(updated_snapshot),
                invoke_fn,
                deactivate_fn,
                free_fn,
            }),
        );
    }

    let result_json = parsed.get("exports").map(|v| v.to_string());

    NativeExtActionOutcome {
        ok: true,
        entry_path: Some(entry_path_str),
        registered_commands,
        host_calls,
        result_json,
        error: None,
    }
}

/// Invokes a command exported by a loaded Rust extension WITHOUT holding the
/// global extension registry lock across the FFI call, allowing concurrent
/// commands (e.g. `fileSearch.search` and `fileSearch.getStatus`) to execute
/// in parallel on background worker threads without blocking each other.
pub fn invoke_rust_extension_command(
    extension_id: &str,
    command_id: &str,
    args_json: &str,
    context_json: Option<&str>,
) -> NativeExtActionOutcome {
    let ext = {
        let guard = match loaded_registry().lock() {
            Ok(g) => g,
            Err(_) => return NativeExtActionOutcome::fail("Rust extension registry lock poisoned"),
        };
        let Some(found) = guard.get(extension_id) else {
            return NativeExtActionOutcome::fail(format!(
                "Rust extension \"{extension_id}\" is not currently loaded"
            ));
        };
        Arc::clone(found)
    };

    let Some(invoke_fn) = ext.invoke_fn else {
        return NativeExtActionOutcome::fail(format!(
            "Rust extension \"{extension_id}\" does not export \"obox_ext_invoke_command\""
        ));
    };

    let call_snapshot = if let Some(raw_ctx) = context_json.filter(|s| !s.is_empty()) {
        if let Ok(fresh) = serde_json::from_str::<ContextSnapshot>(raw_ctx) {
            if let Ok(mut guard) = ext.snapshot.write() {
                *guard = fresh.clone();
            }
            fresh
        } else {
            ext.snapshot.read().map(|g| g.clone()).unwrap_or_default()
        }
    } else {
        ext.snapshot.read().map(|g| g.clone()).unwrap_or_default()
    };

    let c_cmd = match CString::new(command_id) {
        Ok(c) => c,
        Err(e) => return NativeExtActionOutcome::fail(e.to_string()),
    };
    let c_args = match CString::new(args_json) {
        Ok(c) => c,
        Err(e) => return NativeExtActionOutcome::fail(e.to_string()),
    };

    ACTIVE_CALL.with(|cell| {
        *cell.borrow_mut() = Some(ActiveCallState {
            snapshot: call_snapshot,
            registered_commands: Vec::new(),
            host_calls: Vec::new(),
        });
    });

    let raw_out = unsafe {
        let ptr = invoke_fn(c_cmd.as_ptr(), c_args.as_ptr());
        read_and_free(ptr, ext.free_fn)
    };

    let (updated_snapshot, registered_commands, host_calls) = ACTIVE_CALL.with(|cell| {
        if let Some(state) = cell.borrow_mut().take() {
            (Some(state.snapshot), state.registered_commands, state.host_calls)
        } else {
            (None, Vec::new(), Vec::new())
        }
    });

    if let Some(updated) = updated_snapshot {
        if !host_calls.is_empty() {
            if let Ok(mut guard) = ext.snapshot.write() {
                *guard = updated;
            }
        }
    }

    let parsed: Value = serde_json::from_str(&raw_out)
        .unwrap_or_else(|_| json!({ "ok": false, "error": "Invalid JSON returned from command" }));
    let ok = parsed.get("ok").and_then(Value::as_bool).unwrap_or(false);

    NativeExtActionOutcome {
        ok,
        entry_path: Some(ext.entry_path.clone()),
        registered_commands,
        host_calls,
        result_json: parsed.get("result").map(|v| v.to_string()),
        error: parsed.get("error").and_then(Value::as_str).map(String::from),
    }
}

pub fn deactivate_rust_extension(extension_id: &str) -> NativeExtActionOutcome {
    let removed = match loaded_registry().lock() {
        Ok(mut guard) => guard.remove(extension_id),
        Err(_) => return NativeExtActionOutcome::fail("Rust extension registry lock poisoned"),
    };

    let Some(ext) = removed else {
        return NativeExtActionOutcome {
            ok: true,
            entry_path: None,
            registered_commands: Vec::new(),
            host_calls: Vec::new(),
            result_json: None,
            error: None,
        };
    };

    let snap = ext.snapshot.read().map(|g| g.clone()).unwrap_or_default();
    ACTIVE_CALL.with(|cell| {
        *cell.borrow_mut() = Some(ActiveCallState {
            snapshot: snap,
            registered_commands: Vec::new(),
            host_calls: Vec::new(),
        });
    });

    let _raw_out = unsafe {
        let ptr = (ext.deactivate_fn)();
        read_and_free(ptr, ext.free_fn)
    };

    let host_calls = ACTIVE_CALL.with(|cell| {
        cell.borrow_mut()
            .take()
            .map(|s| s.host_calls)
            .unwrap_or_default()
    });

    NativeExtActionOutcome {
        ok: true,
        entry_path: Some(ext.entry_path.clone()),
        registered_commands: Vec::new(),
        host_calls,
        result_json: None,
        error: None,
    }
}

pub fn list_loaded_rust_extensions() -> Vec<String> {
    loaded_registry()
        .lock()
        .map(|g| g.keys().cloned().collect())
        .unwrap_or_default()
}
