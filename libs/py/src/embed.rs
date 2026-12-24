use crate::pth::PthConfig;
use pyo3::ffi;
use std::ffi::{CStr, CString};
use std::os::raw::c_char;
use std::path::Path;
use std::sync::OnceLock;

static INIT_RESULT: OnceLock<Result<PthConfig, String>> = OnceLock::new();

fn to_wide_null_terminated(s: &str) -> Vec<libc::wchar_t> {
    #[cfg(windows)]
    {
        s.encode_utf16()
            .map(|c| c as libc::wchar_t)
            .chain(std::iter::once(0))
            .collect()
    }
    #[cfg(not(windows))]
    {
        s.chars()
            .map(|c| c as libc::wchar_t)
            .chain(std::iter::once(0))
            .collect()
    }
}

/// Directly initializes the embedded `python/3.14t` interpreter inside Rust by reading
/// `python314t._pth` and configuring CPython's `PyConfig` in isolated mode (`isolated = 1`,
/// `use_environment = 0`), completely ignoring any system-installed Python.
pub fn init_embedded_python_from_pth(embed_dir: &Path) -> Result<PthConfig, String> {
    INIT_RESULT
        .get_or_init(|| {
            let canonical_dir = embed_dir
                .canonicalize()
                .unwrap_or_else(|_| embed_dir.to_path_buf());

            let mut pth = match PthConfig::load_from_embed_dir(&canonical_dir) {
                Ok(cfg) => cfg,
                Err(_) => PthConfig {
                    pth_file: canonical_dir.join("python314t._pth"),
                    embed_dir: canonical_dir.clone(),
                    search_paths: vec![canonical_dir.clone()],
                    import_site: true,
                },
            };

            // Also append standard Unix / Windows layout subdirs if they exist on disk
            let extra_subdirs = [
                "lib/python3.14t",
                "lib/python3.14t/lib-dynload",
                "lib/python3.14t/site-packages",
                "Lib",
                "Lib/site-packages",
                "DLLs",
            ];
            for rel in extra_subdirs {
                let candidate = pth.embed_dir.join(rel);
                if candidate.exists() && !pth.search_paths.iter().any(|p| p == &candidate) {
                    pth.search_paths.push(candidate);
                }
            }

            unsafe {
                if ffi::Py_IsInitialized() != 0 {
                    return Ok(pth);
                }

                let mut config: ffi::PyConfig = std::mem::zeroed();
                ffi::PyConfig_InitIsolatedConfig(&mut config);

                // Strict isolation: never touch system Python, PYTHONPATH, PYTHONHOME, or Registry
                config.isolated = 1;
                config.use_environment = 0;
                config.user_site_directory = 0;
                config.site_import = if pth.import_site { 1 } else { 0 };
                config.module_search_paths_set = 1;

                let home_wide = to_wide_null_terminated(&pth.embed_dir.to_string_lossy());
                let status =
                    ffi::PyConfig_SetString(&mut config, &mut config.home, home_wide.as_ptr());
                if ffi::PyStatus_Exception(status) != 0 {
                    ffi::PyConfig_Clear(&mut config);
                    return Err("PyConfig_SetString(home) failed".to_string());
                }

                // Feed every resolved path into CPython's module_search_paths
                for path_entry in &pth.search_paths {
                    let entry_wide = to_wide_null_terminated(&path_entry.to_string_lossy());
                    let st = ffi::PyWideStringList_Append(
                        &mut config.module_search_paths,
                        entry_wide.as_ptr(),
                    );
                    if ffi::PyStatus_Exception(st) != 0 {
                        ffi::PyConfig_Clear(&mut config);
                        return Err(format!(
                            "Failed to append search path entry: {}",
                            path_entry.display()
                        ));
                    }
                }

                let init_status = ffi::Py_InitializeFromConfig(&config);
                ffi::PyConfig_Clear(&mut config);

                if ffi::PyStatus_Exception(init_status) != 0 {
                    let msg = if !init_status.err_msg.is_null() {
                        CStr::from_ptr(init_status.err_msg)
                            .to_string_lossy()
                            .into_owned()
                    } else {
                        "Py_InitializeFromConfig failed".to_string()
                    };
                    return Err(msg);
                }

                // Detach the initializing thread state and release the GIL so subsequent
                // `Python::attach()` calls from any worker thread never deadlock when
                // C-extensions (such as Matplotlib/PIL/kiwisolver) enable the GIL at runtime.
                let _ = ffi::PyEval_SaveThread();
            }

            Ok(pth)
        })
        .clone()
}

fn into_c_json(json_output: String) -> *mut c_char {
    CString::new(json_output)
        .unwrap_or_else(|_| CString::new("{\"ok\":false,\"error\":\"NUL in JSON\"}").unwrap())
        .into_raw()
}

/// C-ABI entry point (`obox_py_exec_from_pth`) so Rust N-API middleware can directly load
/// `obox_py.pyd`/`obox_py.so` and execute Python code in-process via embedded `python/3.14t`.
#[no_mangle]
pub unsafe extern "C" fn obox_py_exec_from_pth(
    embed_dir_utf8: *const c_char,
    code_utf8: *const c_char,
    globals_json_utf8: *const c_char,
) -> *mut c_char {
    let embed_dir = if embed_dir_utf8.is_null() {
        "python/3.14t".to_string()
    } else {
        CStr::from_ptr(embed_dir_utf8).to_string_lossy().into_owned()
    };
    let code = if code_utf8.is_null() {
        String::new()
    } else {
        CStr::from_ptr(code_utf8).to_string_lossy().into_owned()
    };
    let globals = if globals_json_utf8.is_null() {
        None
    } else {
        Some(
            CStr::from_ptr(globals_json_utf8)
                .to_string_lossy()
                .into_owned(),
        )
    };

    let json_output = match init_embedded_python_from_pth(Path::new(&embed_dir)) {
        Ok(_) => pyo3::Python::attach(|py| {
            crate::exec_in_python(py, &code, globals.as_deref())
                .unwrap_or_else(|e| format!("{{\"ok\":false,\"error\":{:?}}}", e.to_string()))
        }),
        Err(err) => format!("{{\"ok\":false,\"error\":{:?}}}", err),
    };

    into_c_json(json_output)
}

/// C-ABI entry point (`obox_py_runtime_info_from_pth`) returning embedded Python 3.14t status
/// and installed package versions (`numpy`, `pandas`, `matplotlib`) as JSON.
#[no_mangle]
pub unsafe extern "C" fn obox_py_runtime_info_from_pth(
    embed_dir_utf8: *const c_char,
) -> *mut c_char {
    let embed_dir = if embed_dir_utf8.is_null() {
        "python/3.14t".to_string()
    } else {
        CStr::from_ptr(embed_dir_utf8).to_string_lossy().into_owned()
    };

    let json_output = match init_embedded_python_from_pth(Path::new(&embed_dir)) {
        Ok(_) => pyo3::Python::attach(|py| {
            crate::runtime_info_in_python(py)
                .unwrap_or_else(|e| format!("{{\"ok\":false,\"error\":{:?}}}", e.to_string()))
        }),
        Err(err) => format!("{{\"ok\":false,\"error\":{:?}}}", err),
    };

    into_c_json(json_output)
}

/// C-ABI entry point (`obox_py_webagg_from_pth`) dispatching Matplotlib WebAgg commands in-process.
#[no_mangle]
pub unsafe extern "C" fn obox_py_webagg_from_pth(
    embed_dir_utf8: *const c_char,
    cmd_json_utf8: *const c_char,
) -> *mut c_char {
    let embed_dir = if embed_dir_utf8.is_null() {
        "python/3.14t".to_string()
    } else {
        CStr::from_ptr(embed_dir_utf8).to_string_lossy().into_owned()
    };
    let cmd_json = if cmd_json_utf8.is_null() {
        "{}".to_string()
    } else {
        CStr::from_ptr(cmd_json_utf8).to_string_lossy().into_owned()
    };

    let json_output = match init_embedded_python_from_pth(Path::new(&embed_dir)) {
        Ok(_) => pyo3::Python::attach(|py| {
            crate::webagg::webagg_command_in_python(py, &cmd_json)
                .unwrap_or_else(|e| format!("{{\"ok\":false,\"error\":{:?}}}", e.to_string()))
        }),
        Err(err) => format!("{{\"ok\":false,\"error\":{:?}}}", err),
    };

    into_c_json(json_output)
}

/// Frees a C string previously returned by `obox_py_*_from_pth`.
#[no_mangle]
pub unsafe extern "C" fn obox_py_free_string(ptr: *mut c_char) {
    if !ptr.is_null() {
        let _ = CString::from_raw(ptr);
    }
}
