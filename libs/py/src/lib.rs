pub mod embed;
pub mod pth;
pub mod webagg;

use pth::PthConfig;
use pyo3::prelude::*;
use pyo3::types::{PyDict, PyList, PyModule};
use serde::Serialize;
use std::ffi::CString;
use std::path::Path;
use std::time::Instant;

#[derive(Serialize)]
struct ExecResponse {
    ok: bool,
    stdout: String,
    stderr: String,
    result_repr: Option<String>,
    uses_matplotlib: bool,
    recommended_backend: String,
    duration_ms: u128,
    runtime: String,
    error: Option<String>,
}

#[derive(Serialize)]
struct RuntimeInfoResponse {
    python_version: String,
    executable: String,
    gil_enabled: bool,
    free_threaded: bool,
    embed_python_dir: String,
    pth_config: Option<PthConfig>,
    packages: PackageVersions,
}

#[derive(Serialize)]
struct PackageVersions {
    numpy: Option<String>,
    pandas: Option<String>,
    matplotlib: Option<String>,
    pip: Option<String>,
    paramiko: Option<String>,
    nuitka: Option<String>,
}

fn detect_matplotlib_usage(code: &str) -> bool {
    let lower = code.to_lowercase();
    lower.contains("import matplotlib")
        || lower.contains("from matplotlib")
        || lower.contains("matplotlib.pyplot")
        || lower.contains("plt.")
        || lower.contains("mpl_toolkits")
}

fn probe_package_version(py: Python<'_>, pkg_name: &str) -> Option<String> {
    if let Ok(sys_mod) = PyModule::import(py, "sys") {
        if let Ok(modules) = sys_mod.getattr("modules") {
            if let Ok(loaded) = modules.get_item(pkg_name) {
                if let Ok(ver) = loaded
                    .getattr("__version__")
                    .and_then(|v| v.extract::<String>())
                {
                    if !ver.trim().is_empty() {
                        return Some(ver);
                    }
                }
            }
        }
    }
    if let Ok(meta) = PyModule::import(py, "importlib.metadata") {
        if let Ok(ver) = meta
            .call_method1("version", (pkg_name,))
            .and_then(|v| v.extract::<String>())
        {
            if !ver.trim().is_empty() {
                return Some(ver);
            }
        }
    }
    if let Ok(util) = PyModule::import(py, "importlib.util") {
        if let Ok(spec) = util.call_method1("find_spec", (pkg_name,)) {
            if !spec.is_none() {
                return Some("installed".to_string());
            }
        }
    }
    None
}

/// Applies paths declared in `python/3.14t/python314t._pth` onto `sys.path` if not already present.
pub(crate) fn sync_pth_into_sys_path(py: Python<'_>, embed_dir: &Path) -> Option<PthConfig> {
    let pth = PthConfig::load_from_embed_dir(embed_dir).ok()?;
    if let Ok(sys_mod) = PyModule::import(py, "sys") {
        if let Ok(sys_path_any) = sys_mod.getattr("path") {
            if let Ok(sys_path) = sys_path_any.cast::<PyList>() {
                let existing: Vec<String> = sys_path.extract().unwrap_or_default();
                for entry in &pth.search_paths {
                    let entry_str = entry.to_string_lossy().to_string();
                    if entry.exists() && !existing.iter().any(|p| p == &entry_str) {
                        let _ = sys_path.append(entry_str);
                    }
                }
            }
        }
    }
    Some(pth)
}

/// Shared execution core used by both the PyO3 `.pyd` `exec()` function and the
/// in-process Rust `embed::obox_py_exec_from_pth()` entry point.
pub(crate) fn exec_in_python(
    py: Python<'_>,
    code: &str,
    globals_json: Option<&str>,
) -> PyResult<String> {
    let started = Instant::now();
    let uses_matplotlib = detect_matplotlib_usage(code);
    let recommended_backend = if uses_matplotlib {
        "matplotlib-webagg".to_string()
    } else {
        "python3.14t-pyo3".to_string()
    };

    let embed_dir = option_env!("OBOX_EMBED_PYTHON_DIR").unwrap_or("python/3.14t");
    let _ = sync_pth_into_sys_path(py, Path::new(embed_dir));

    let io_mod = PyModule::import(py, "io")?;
    let sys_mod = PyModule::import(py, "sys")?;
    let json_mod = PyModule::import(py, "json")?;
    let traceback_mod = PyModule::import(py, "traceback")?;

    let stdout_buf = io_mod.call_method0("StringIO")?;
    let stderr_buf = io_mod.call_method0("StringIO")?;

    let prev_stdout = sys_mod.getattr("stdout")?;
    let prev_stderr = sys_mod.getattr("stderr")?;
    sys_mod.setattr("stdout", &stdout_buf)?;
    sys_mod.setattr("stderr", &stderr_buf)?;

    let exec_globals = PyDict::new(py);
    exec_globals.set_item("__name__", "__obox_exec__")?;

    if let Some(raw_json) = globals_json {
        if !raw_json.trim().is_empty() {
            if let Ok(parsed) = json_mod.call_method1("loads", (raw_json,)) {
                if let Ok(dict) = parsed.cast::<PyDict>() {
                    for (k, v) in dict.iter() {
                        exec_globals.set_item(k, v)?;
                    }
                }
            }
        }
    }

    if uses_matplotlib {
        if let Ok(mpl) = PyModule::import(py, "matplotlib") {
            let _ = mpl.call_method1("use", ("Agg",));
        }
    }

    let c_code = CString::new(code).map_err(|e| {
        pyo3::exceptions::PyValueError::new_err(format!("Code contains interior NUL byte: {e}"))
    })?;

    let run_result = py.run(c_code.as_c_str(), Some(&exec_globals), None);

    let _ = sys_mod.setattr("stdout", prev_stdout);
    let _ = sys_mod.setattr("stderr", prev_stderr);

    let stdout: String = stdout_buf
        .call_method0("getvalue")
        .and_then(|v| v.extract())
        .unwrap_or_default();
    let mut stderr: String = stderr_buf
        .call_method0("getvalue")
        .and_then(|v| v.extract())
        .unwrap_or_default();

    let (ok, error, result_repr) = match run_result {
        Ok(()) => {
            let repr = exec_globals
                .get_item("__obox_result__")
                .ok()
                .flatten()
                .and_then(|val| val.repr().ok())
                .and_then(|r| r.extract::<String>().ok());
            (true, None, repr)
        }
        Err(err) => {
            let formatted = traceback_mod
                .call_method1(
                    "format_exception",
                    (err.get_type(py), err.value(py), err.traceback(py)),
                )
                .and_then(|lines| {
                    let parts: Vec<String> = lines.extract()?;
                    Ok(parts.join(""))
                })
                .unwrap_or_else(|_| err.to_string());
            if !stderr.is_empty() && !stderr.ends_with('\n') {
                stderr.push('\n');
            }
            stderr.push_str(&formatted);
            (false, Some(err.to_string()), None)
        }
    };

    let response = ExecResponse {
        ok,
        stdout,
        stderr,
        result_repr,
        uses_matplotlib,
        recommended_backend,
        duration_ms: started.elapsed().as_millis(),
        runtime: "python3.14t-pyo3".to_string(),
        error,
    };

    serde_json::to_string(&response)
        .map_err(|e| pyo3::exceptions::PyRuntimeError::new_err(e.to_string()))
}

/// Core `.pyd` `exec(code, globals_json=None)` interface exposed by `obox_py`.
#[pyfunction]
#[pyo3(signature = (code, globals_json=None))]
fn exec(py: Python<'_>, code: &str, globals_json: Option<&str>) -> PyResult<String> {
    exec_in_python(py, code, globals_json)
}

/// Parses and returns the resolved `python/3.14t/python314t._pth` configuration as JSON.
#[pyfunction]
#[pyo3(signature = (embed_dir=None))]
fn read_pth(embed_dir: Option<&str>) -> PyResult<String> {
    let dir = embed_dir.unwrap_or(option_env!("OBOX_EMBED_PYTHON_DIR").unwrap_or("python/3.14t"));
    let pth = PthConfig::load_from_embed_dir(Path::new(dir))
        .map_err(pyo3::exceptions::PyFileNotFoundError::new_err)?;
    serde_json::to_string(&pth)
        .map_err(|e| pyo3::exceptions::PyRuntimeError::new_err(e.to_string()))
}

/// Shared runtime info core used by both `obox_py.runtime_info()` and the C-ABI entry point.
pub(crate) fn runtime_info_in_python(py: Python<'_>) -> PyResult<String> {
    let embed_dir = std::env::var("OBOX_EMBED_PYTHON_DIR")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| option_env!("OBOX_EMBED_PYTHON_DIR").unwrap_or("python/3.14t").to_string());
    let pth_config = sync_pth_into_sys_path(py, Path::new(&embed_dir));

    let sys_mod = PyModule::import(py, "sys")?;
    let python_version: String = sys_mod.getattr("version")?.extract()?;
    let executable: String = sys_mod.getattr("executable")?.extract()?;

    let gil_enabled: bool = sys_mod
        .getattr("_is_gil_enabled")
        .and_then(|f| f.call0())
        .and_then(|v| v.extract())
        .unwrap_or(true);

    let info = RuntimeInfoResponse {
        python_version,
        executable,
        gil_enabled,
        free_threaded: !gil_enabled,
        embed_python_dir: embed_dir,
        pth_config,
        packages: PackageVersions {
            numpy: probe_package_version(py, "numpy"),
            pandas: probe_package_version(py, "pandas"),
            matplotlib: probe_package_version(py, "matplotlib"),
            pip: probe_package_version(py, "pip"),
            paramiko: probe_package_version(py, "paramiko"),
            nuitka: probe_package_version(py, "nuitka"),
        },
    };

    serde_json::to_string(&info)
        .map_err(|e| pyo3::exceptions::PyRuntimeError::new_err(e.to_string()))
}

/// Reports embedded Python 3.14t free-threaded status, parsed `._pth`, and pre-installed package versions.
#[pyfunction]
fn runtime_info(py: Python<'_>) -> PyResult<String> {
    runtime_info_in_python(py)
}

/// Dispatches an interactive Matplotlib WebAgg (`backend_webagg_core`) JSON command in-process.
#[pyfunction]
fn webagg_command(py: Python<'_>, cmd_json: &str) -> PyResult<String> {
    webagg::webagg_command_in_python(py, cmd_json)
}

/// Free-threaded Python 3.14t compatible PyO3 extension module (`obox_py.pyd` / `obox_py.so`).
#[pymodule(gil_used = false)]
fn obox_py(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add_function(wrap_pyfunction!(exec, m)?)?;
    m.add_function(wrap_pyfunction!(read_pth, m)?)?;
    m.add_function(wrap_pyfunction!(runtime_info, m)?)?;
    m.add_function(wrap_pyfunction!(webagg_command, m)?)?;
    m.add("__version__", env!("CARGO_PKG_VERSION"))?;
    Ok(())
}
