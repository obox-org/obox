use obox_ext_sdk::{ContextSnapshot, OboxHostVTable, OBOX_EXT_ABI_VERSION};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::cell::RefCell;
use std::collections::HashMap;
use std::ffi::{CStr, CString};
use std::fs;
use std::os::raw::{c_char, c_void};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::time::UNIX_EPOCH;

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
            "commands.registerCommand" => {
                if let Some(cmd) = params.get("command").and_then(Value::as_str) {
                    if !cmd.is_empty() && !state.registered_commands.iter().any(|c| c == cmd) {
                        state.registered_commands.push(cmd.to_string());
                    }
                }
                json!({ "ok": true })
            }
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
