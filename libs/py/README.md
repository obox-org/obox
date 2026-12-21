# `libs/py` — Rust + PyO3 Bridge to Embedded Python 3.14t

`libs/py` connects directly to the integrated `../../python/3.14t` embeddable runtime (with pre-installed `numpy`, `pandas`, `matplotlib`) and **never uses system Python**.

## How Rust Uses `python314t._pth`
- `python314t._pth` / `python314._pth` is CPython's plain-text embeddable path isolation file (not an executable).
- `src/pth.rs` parses `python/3.14t/python314t._pth` directly in Rust (`python314.zip`, `.`, `Lib/site-packages`, `import site`).
- `src/embed.rs` feeds the parsed `._pth` paths into `PyConfig_InitIsolatedConfig` + `Py_InitializeFromConfig` (`isolated = 1`, `use_environment = 0`) so Rust embeds `python314t.dll` completely isolated from system Python, exposing `obox_py_exec_from_pth`.
- `src/lib.rs` exposes the PyO3 module `obox_py` (`#[pymodule(gil_used = false)]`) with `exec(code, globals_json)`, `read_pth(embed_dir)`, and `runtime_info()`.

## Build Commands

```bash
# Build .pyd extension module -> libs/py/dist/obox_py.pyd
npm run build:py

# Build standalone Rust/C-ABI library embedding python314t.dll via ._pth
cargo build --release --manifest-path libs/py/Cargo.toml --no-default-features --features embed-host
```
