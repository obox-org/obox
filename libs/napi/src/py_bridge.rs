use std::ffi::{c_void, CStr, CString};
use std::os::raw::c_char;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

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
        fn SetDllDirectoryW(lp_path_name: *const u16) -> i32;
    }

    pub struct NativeLibrary {
        handle: *mut c_void,
    }

    unsafe impl Send for NativeLibrary {}

    pub unsafe fn set_search_dir(dir: &Path) {
        let wide: Vec<u16> = OsStr::new(dir)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let _ = SetDllDirectoryW(wide.as_ptr());
    }

    impl NativeLibrary {
        pub unsafe fn open(path: &Path, _global: bool) -> Result<Self, String> {
            let wide: Vec<u16> = OsStr::new(path)
                .encode_wide()
                .chain(std::iter::once(0))
                .collect();
            let handle = LoadLibraryW(wide.as_ptr());
            if handle.is_null() {
                return Err(format!("Failed to load Windows library: {}", path.display()));
            }
            Ok(Self { handle })
        }

        pub unsafe fn get_symbol(&self, name: &str) -> Result<*mut c_void, String> {
            let c_name = CString::new(name).map_err(|e| e.to_string())?;
            let sym = GetProcAddress(self.handle, c_name.as_ptr());
            if sym.is_null() {
                return Err(format!("Missing symbol \"{name}\" in obox_py library"));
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
    #[cfg(target_os = "macos")]
    const RTLD_GLOBAL: i32 = 0x8;
    #[cfg(not(target_os = "macos"))]
    const RTLD_GLOBAL: i32 = 0x100;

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

    pub unsafe fn set_search_dir(_dir: &Path) {}

    impl NativeLibrary {
        pub unsafe fn open(path: &Path, global: bool) -> Result<Self, String> {
            let c_path = CString::new(path.as_os_str().as_bytes())
                .map_err(|_| "Library path contains NUL byte".to_string())?;
            let flags = if global {
                RTLD_NOW | RTLD_GLOBAL
            } else {
                RTLD_NOW
            };
            let handle = dlopen(c_path.as_ptr(), flags);
            if handle.is_null() {
                let err_ptr = dlerror();
                let err_msg = if err_ptr.is_null() {
                    format!("Failed to dlopen {}", path.display())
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
                return Err(format!("Missing symbol \"{name}\" in obox_py library"));
            }
            Ok(sym)
        }
    }
}

type ExecFromPthFn =
    unsafe extern "C" fn(*const c_char, *const c_char, *const c_char) -> *mut c_char;
type RuntimeInfoFromPthFn = unsafe extern "C" fn(*const c_char) -> *mut c_char;
type WebAggFromPthFn = unsafe extern "C" fn(*const c_char, *const c_char) -> *mut c_char;
type FreeStringFn = unsafe extern "C" fn(*mut c_char);

struct LoadedPyBridge {
    _preloaded_libs: Vec<dynlib::NativeLibrary>,
    _pyd_lib: dynlib::NativeLibrary,
    pyd_path: PathBuf,
    exec_fn: ExecFromPthFn,
    runtime_info_fn: RuntimeInfoFromPthFn,
    webagg_fn: WebAggFromPthFn,
    free_fn: FreeStringFn,
}

static PY_BRIDGE: OnceLock<Mutex<Option<LoadedPyBridge>>> = OnceLock::new();

fn bridge_slot() -> &'static Mutex<Option<LoadedPyBridge>> {
    PY_BRIDGE.get_or_init(|| Mutex::new(None))
}

fn preload_embedded_python_libs(embed_dir: &Path) -> Vec<dynlib::NativeLibrary> {
    let mut loaded = Vec::new();
    unsafe {
        dynlib::set_search_dir(embed_dir);
    }

    #[cfg(windows)]
    let candidates = [
        embed_dir.join("python3.dll"),
        embed_dir.join("python314t.dll"),
        embed_dir.join("python314.dll"),
    ];

    #[cfg(target_os = "macos")]
    let candidates = [
        embed_dir.join("lib").join("libpython3.14t.dylib"),
        embed_dir.join("libpython3.14t.dylib"),
        embed_dir.join("lib").join("libpython3.14.dylib"),
    ];

    #[cfg(all(unix, not(target_os = "macos")))]
    let candidates = [
        embed_dir.join("lib").join("libpython3.14t.so.1.0"),
        embed_dir.join("lib").join("libpython3.14t.so"),
        embed_dir.join("libpython3.14t.so.1.0"),
        embed_dir.join("libpython3.14t.so"),
        embed_dir.join("lib").join("libpython3.14.so.1.0"),
        embed_dir.join("lib").join("libpython3.14.so"),
    ];

    for candidate in candidates {
        if candidate.is_file() {
            if let Ok(lib) = unsafe { dynlib::NativeLibrary::open(&candidate, true) } {
                loaded.push(lib);
            }
        }
    }
    loaded
}

fn ensure_loaded<'a>(
    guard: &'a mut Option<LoadedPyBridge>,
    embed_dir: &Path,
    pyd_path: &Path,
) -> Result<&'a LoadedPyBridge, String> {
    if guard.is_none() {
        if !pyd_path.is_file() {
            return Err(format!(
                "Rust PyO3 library not found at {}",
                pyd_path.display()
            ));
        }

        let preloaded = preload_embedded_python_libs(embed_dir);
        let pyd_lib = unsafe { dynlib::NativeLibrary::open(pyd_path, false) }?;

        let (exec_fn, runtime_info_fn, webagg_fn, free_fn) = unsafe {
            let exec_sym = pyd_lib.get_symbol("obox_py_exec_from_pth")?;
            let info_sym = pyd_lib.get_symbol("obox_py_runtime_info_from_pth")?;
            let webagg_sym = pyd_lib.get_symbol("obox_py_webagg_from_pth")?;
            let free_sym = pyd_lib.get_symbol("obox_py_free_string")?;
            (
                std::mem::transmute::<*mut c_void, ExecFromPthFn>(exec_sym),
                std::mem::transmute::<*mut c_void, RuntimeInfoFromPthFn>(info_sym),
                std::mem::transmute::<*mut c_void, WebAggFromPthFn>(webagg_sym),
                std::mem::transmute::<*mut c_void, FreeStringFn>(free_sym),
            )
        };

        *guard = Some(LoadedPyBridge {
            _preloaded_libs: preloaded,
            _pyd_lib: pyd_lib,
            pyd_path: pyd_path.to_path_buf(),
            exec_fn,
            runtime_info_fn,
            webagg_fn,
            free_fn,
        });
    }

    guard
        .as_ref()
        .ok_or_else(|| "Failed to initialize obox_py bridge".to_string())
}

unsafe fn read_and_free(ptr: *mut c_char, free_fn: FreeStringFn) -> String {
    if ptr.is_null() {
        return "{\"ok\":false,\"error\":\"Null response from obox_py\"}".to_string();
    }
    let out = CStr::from_ptr(ptr).to_string_lossy().into_owned();
    free_fn(ptr);
    out
}

pub fn exec_via_pyd(
    embed_dir: &str,
    pyd_path: &str,
    code: &str,
    globals_json: Option<&str>,
) -> Result<String, String> {
    let mut guard = bridge_slot()
        .lock()
        .map_err(|_| "Python middleware lock poisoned".to_string())?;
    let bridge = ensure_loaded(&mut guard, Path::new(embed_dir), Path::new(pyd_path))?;

    let c_embed = CString::new(embed_dir).map_err(|e| e.to_string())?;
    let c_code = CString::new(code).map_err(|e| e.to_string())?;
    let c_globals = match globals_json {
        Some(g) => Some(CString::new(g).map_err(|e| e.to_string())?),
        None => None,
    };
    let globals_ptr = c_globals
        .as_ref()
        .map(|s| s.as_ptr())
        .unwrap_or(std::ptr::null());

    let _ = &bridge.pyd_path;
    let out = unsafe {
        let ptr = (bridge.exec_fn)(c_embed.as_ptr(), c_code.as_ptr(), globals_ptr);
        read_and_free(ptr, bridge.free_fn)
    };
    Ok(out)
}

pub fn runtime_info_via_pyd(embed_dir: &str, pyd_path: &str) -> Result<String, String> {
    let mut guard = bridge_slot()
        .lock()
        .map_err(|_| "Python middleware lock poisoned".to_string())?;
    let bridge = ensure_loaded(&mut guard, Path::new(embed_dir), Path::new(pyd_path))?;

    let c_embed = CString::new(embed_dir).map_err(|e| e.to_string())?;
    let out = unsafe {
        let ptr = (bridge.runtime_info_fn)(c_embed.as_ptr());
        read_and_free(ptr, bridge.free_fn)
    };
    Ok(out)
}

pub fn webagg_via_pyd(embed_dir: &str, pyd_path: &str, cmd_json: &str) -> Result<String, String> {
    let mut guard = bridge_slot()
        .lock()
        .map_err(|_| "Python middleware lock poisoned".to_string())?;
    let bridge = ensure_loaded(&mut guard, Path::new(embed_dir), Path::new(pyd_path))?;

    let c_embed = CString::new(embed_dir).map_err(|e| e.to_string())?;
    let c_cmd = CString::new(cmd_json).map_err(|e| e.to_string())?;
    let out = unsafe {
        let ptr = (bridge.webagg_fn)(c_embed.as_ptr(), c_cmd.as_ptr());
        read_and_free(ptr, bridge.free_fn)
    };
    Ok(out)
}
