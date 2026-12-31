---
name: obox-rust-extension
description: Guide for building native Rust cdylib extensions (runtime: "rust") with obox-ext-sdk, C-ABI exports, low-RAM patterns, and 6-platform .oix GitHub Actions CI.
---

# obox Rust Native Extension Skill

> **HOST API & RUST ARCHITECTURE POLICY**:
> - **Call `obox.*` Host APIs First**: Within `obox`, the underlying functions of `obox`'s host APIs (`obox.workspace.fs.*`, `obox.db.*`, `obox.net.fetch(...)`, `obox.native.*`) are implemented in **Rust** (`libs/obox-napi`, `libs/obox-tasks`, `libs/obox-render`, `libs/obox-ext-host`) so every extension gets native performance, async concurrency, and unified permission/proxy governance automatically. Do **NOT** write extension-side Rust, C, or C++ code just to re-implement file reading/writing, directory operations, or HTTP/HTTPS requests — call `obox.*` APIs instead!
> - **When to Write Rust**:
>   - **Reusable low-level capabilities**: Implement the underlying host function in Rust inside `obox` (`libs/obox-napi`) and expose it via `@obox/api`.
>   - **Extension-specific `runtime: "rust"`**: Restrict strictly to specialized native/compute workloads not covered by `@obox/api` (e.g., OS-level NTFS MFT / Spotlight indexers, platform hooks, or domain-specific algorithms).
> - **Strictly Prohibited Direct File/Network I/O & C/C++ FFI**: Never embed C/C++ (`cc`, `bindgen`, `extern "C"`, `fopen`, `libcurl`) or direct Rust file/network crates (`std::fs`, `tokio::fs`, `reqwest`, `ureq`, `hyper`, `std::net`, `std::process::Command`) to bypass obox host APIs. Even inside a `runtime: "rust"` extension, **ALL file I/O and network operations MUST go through `obox.workspace.fs.*`, `obox.net.fetch(...)`, and `obox.db.*`** via `obox-ext-sdk` so obox's permission manager, confinement, and proxy settings remain enforced.
> - **Frontend UI Delegation (Mandatory)**: Whenever a Rust extension provides a micro-app UI (`contributes.apps`), you **MUST** invoke **`.agents/skills/obox-frontend-design/SKILL.md`** (grounded in root `/DESIGN.md`) and build the UI with the **54 built-in `<obox-*>` Web Components** first.

## 1. Crate Configuration (`Cargo.toml`)

```toml
[package]
name = "my-rust-ext"
version = "1.0.0"
edition = "2021"

[lib]
name = "index"
crate-type = ["cdylib"]

[dependencies]
obox-ext-sdk = { git = "https://github.com/obox-org/obox.git", package = "obox-ext-sdk" }
serde = { version = "1", features = ["derive"] }
serde_json = "1"

[profile.release]
opt-level = "z"
lto = true
codegen-units = 1
strip = true
```

## 2. Entrypoint & C-ABI Export (`src/lib.rs`)

Use `obox_ext_sdk::obox_export_extension!(activate, deactivate)` to export all required C-ABI symbols (`obox_ext_abi_version`, `obox_ext_activate`, `obox_ext_invoke_command`, `obox_ext_deactivate`, `obox_ext_free_string`):

```rust
use obox_ext_sdk::{obox_export_extension, ExtensionContext, OboxApi};
use serde_json::{json, Value};

fn activate(ctx: &mut ExtensionContext, obox: &OboxApi) -> Result<Value, String> {
    let ext_id = ctx.extension_id.clone();
    let d = obox.commands.register_command("myExt.ping", move |args| {
        Ok(json!({ "ok": true, "extensionId": ext_id, "args": args }))
    });
    ctx.subscriptions.push(d);
    Ok(json!({ "ready": true }))
}

fn deactivate() {
    // Stop background threads, release caches, close file handles
}

obox_export_extension!(activate, deactivate);
```

### Mandatory Host APIs, Permissions & `obox://` Deep Links from Rust
- `obox.net.fetch(...)` **(Required for ALL network calls)**: Calls host proxy-aware HTTP/HTTPS/SOCKS5 network bridge (`net.fetch` host RPC), gated by `PermissionManager` (`NET_ACCESS` / `NET_LOCAL`, blocking internal bridge port & `169.254.x.x` metadata). **Never** add `reqwest`, `ureq`, `hyper`, `curl`, or raw `std::net` sockets.
- `obox.workspace.fs.*` **(Required for ALL file I/O)**: All filesystem operations (`read_file`, `write_file`, `stat`, `read_directory`, `create_directory`, `delete`) MUST go through `obox.workspace.fs.*` (guarded by `obox-ext-host` via authenticated loopback `POST /fs/authorize` and strict canonical path confinement). **Never** call `std::fs`, `tokio::fs`, or C/C++ `fopen`/`read`/`write` directly. Paths inside `ctx.extension_path` (including `storage/` & `data/`) and `ctx.global_storage_path` run without prompting; external paths require `FS_READ`/`FS_WRITE` permission. Declare required permissions in `manifest.json` `"permissions"`.
- `obox.ai.chat(...)`: Calls host single-turn AI chat (`ai.chat` host RPC, gated by `AI_CHAT`) with optional base64 images.
- `obox.python.matplotlib.render_png(...)`: Invokes embedded Python 3.14t `obox_py.pyd` via `obox-ext-host` (gated by `PYTHON_EXEC`, only when scientific plotting is genuinely required).
- `obox://{extensionName}.{author}/{command}`: Commands registered via `obox.commands.register_command(...)` can be invoked directly via OS `obox://` deep links (including suffix matching, e.g. `myExt.study` for `/study`), receiving query params + `__oboxProtocol` in `args`.

## 3. Manifest Requirements (`manifest.json`)

```json
{
  "id": "my-rust-ext.community",
  "name": "%ext.name%",
  "author": "community",
  "publisher": "community",
  "version": "1.0.0",
  "description": "%ext.description%",
  "icon": "Cpu",
  "category": "utilities",
  "runtime": "rust",
  "target": "win32-x64",
  "main": "index.dll",
  "contributes": {
    "commands": [{ "command": "myExt.ping", "title": "Ping" }]
  }
}
```

Platform binary mapping during `.oix` packaging:
- `win32-x64`, `win32-arm64` → `main: "index.dll"` (from `index.dll`)
- `darwin-x64`, `darwin-arm64` → `main: "index.dylib"` (from `libindex.dylib`)
- `linux-x64`, `linux-arm64` → `main: "index.so"` (from `libindex.so`)

Category selection: set `"category"` (and each `contributes.apps[].category`) according to extension type — `"developer"` (开发工具), `"utilities"` (实用工具, e.g. file/app search, system tools), `"productivity"` (效率专注), or `"custom"` (其他, only when none of the above apply).

## 4. Storage, Latency & Memory Guidelines

- **Persistent Storage (`<extensionDir>/storage/` & `<extensionDir>/data/`)**: Persist user data inside `PathBuf::from(&ctx.extension_path).join("storage")` (atomic temp-file + rename JSON/binary store), `ctx.global_storage_path`, or `obox.db` (`<extensionDir>/data/`). Both `storage/` and `data/` are preserved across `.oix` upgrades, blocked from static HTTP asset serving, and exempt from `workspace.fs` external-path authorization prompts.
- **Keep steady-state RSS tiny**: Use compact flat arrays, interned directory strings, or SQLite (`PRAGMA cache_size = -1024; PRAGMA mmap_size = 0;`) rather than retaining huge HashMaps in RAM.
- **Cancel stale searches**: For search providers, maintain an `AtomicU64` sequence counter (`SEARCH_SEQ.fetch_add(1)`) and abort older scans immediately when a newer query arrives.
- **Clean shutdown**: Signal background worker threads via `AtomicBool` in `deactivate()` and join them cleanly.

## 5. 6-Platform GitHub Actions CI Matrix

Always build all 6 targets for cross-platform `.oix` releases:
- `win32-x64` (`windows-latest`, `x86_64-pc-windows-msvc`)
- `win32-arm64` (`windows-latest`, `aarch64-pc-windows-msvc`)
- `darwin-x64` (`macos-15`, `x86_64-apple-darwin`)
- `darwin-arm64` (`macos-15`, `aarch64-apple-darwin`)
- `linux-x64` (`ubuntu-latest`, `x86_64-unknown-linux-gnu`)
- `linux-arm64` (`ubuntu-24.04-arm`, `aarch64-unknown-linux-gnu`)

Always use `macos-15` (never deprecated `macos-14`) and generate `SHA256SUMS.txt` alongside `.oix` artifacts.
